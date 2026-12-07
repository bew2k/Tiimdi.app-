"""Learning-to-Rank for the deal feed: a logistic click model with position-bias correction.

How it fits together (see docs/ML.md for the full description and the experiment):

1. The deterministic formula in ranking.py stays the baseline and the *logging policy*: users see deals
   in the formula's order, so clicks are biased towards the top positions (position bias).
2. Training data are impressions (event "view") and positive feedback ("click", "save", "upvote") from
   the interaction_events table. While the service has few real users, they are complemented by sessions
   from a student-behaviour simulator based on the position-based click model
   (Richardson et al., 2007; Craswell et al., 2008).
3. The model is a logistic regression fitted by IRLS (Newton's method) with L2 regularisation. The shown
   position enters training as one-hot features and is fixed to the first position at serving time, so the
   model separates "the deal is attractive" from "the deal was shown higher".
4. Champion / challenger: a trained model is promoted only if its NDCG@5 on held-out sessions is not worse
   than the formula's. Otherwise /deals/nearby?sort=ml answers with the formula (ranker = "formula").

Only numpy and the standard library are used, so the module is easy to test and to read.
"""
import asyncio
import logging
import math
import random
import time
from datetime import datetime, timedelta, timezone

import numpy as np

from . import ranking

log = logging.getLogger("tiimdi.ml")

ALMATY = timezone(timedelta(hours=5))           # Kazakhstan uses a single time zone UTC+5 since 2024
CAMPUS = (43.2352, 76.9094)                     # reference point of the simulated users (lat, lon)
CATEGORIES = ("canteen", "fastfood", "cafe", "bakery", "grocery", "coffee")
MEAL_CATEGORIES = {"canteen", "fastfood", "cafe"}
PRIOR = 1.0 / len(CATEGORIES)                   # affinity of a user without history

FEATURES = ("discount", "cheap", "in_budget", "close", "popular", "rating",
            "open_now", "affinity", "box", "happy_hour", "lunch_meal")
FEATURE_LABELS = {
    "discount": "скидка", "cheap": "дешевле бюджета", "in_budget": "укладывается в бюджет",
    "close": "близко", "popular": "цену подтверждают", "rating": "высокий рейтинг",
    "open_now": "открыто сейчас", "affinity": "ваша любимая категория", "box": "сюрприз-бокс",
    "happy_hour": "счастливые часы", "lunch_meal": "обед в обеденное время",
}
FEATURE_LABELS_EN = {
    "discount": "discount", "cheap": "cheaper than budget", "in_budget": "fits the budget",
    "close": "distance (closeness)", "popular": "price confirmations", "rating": "venue rating",
    "open_now": "open now", "affinity": "personal category affinity", "box": "surprise box",
    "happy_hour": "happy hour", "lunch_meal": "full meal at lunch time",
}
POS_LEVELS = 5          # one-hot for shown positions 2, 3, 4, 5 and 6+ (position 1 is the reference)

# ---------------------------------------------------------------- simulator assumptions
# Hidden "true" preferences of the simulated students. The model never sees these numbers: it only sees
# features and clicks. "taste" is the user's real favourite category; the model observes it only through
# the noisy "affinity" feature computed from past clicks.
TRUE_WEIGHTS = {"discount": 1.2, "cheap": 1.5, "in_budget": 1.4, "close": 1.8, "popular": 0.4,
                "rating": 0.9, "open_now": 1.6, "taste": 1.3, "box": 0.3, "happy_hour": 0.2,
                "lunch_meal": 0.8}
TRUE_BIAS = -4.6
# Probability that a user looks at the item at position p (decreasing with position)
EXAMINATION = (1.0, 0.72, 0.55, 0.44, 0.36, 0.30, 0.26, 0.22, 0.19, 0.17)
TOP_K = len(EXAMINATION)
TASTE_SHARES = (30, 35, 20, 5, 2, 8)            # canteen, fastfood, cafe, bakery, grocery, coffee
HOUR_WEIGHTS = {h: (3 if 12 <= h < 15 else 2 if h in (9, 10, 11, 15, 16, 17, 18, 19) else 1) for h in range(8, 23)}

# ---------------------------------------------------------------- active model (in memory)
ACTIVE: "LogisticRanker | None" = None
ACTIVE_INFO: dict | None = None
_train_lock = asyncio.Lock()


# ================================================================ features
def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def minute_now() -> int:
    now = datetime.now(ALMATY)
    return now.hour * 60 + now.minute


def minute_of(ts: datetime) -> int:
    t = ts.astimezone(ALMATY)
    return t.hour * 60 + t.minute


def open_at(hours: str | None, minute: int) -> float:
    """1 if the venue is open at `minute` of the day, 0 if closed, 0.5 if the hours are unknown."""
    import re
    m = re.search(r"(\d{1,2}):(\d{2})\D+(\d{1,2}):(\d{2})", hours or "")
    if not m:
        return 0.5
    a, b = int(m[1]) * 60 + int(m[2]), int(m[3]) * 60 + int(m[4])
    inside = (a <= minute < b) if a <= b else (minute >= a or minute < b)
    return 1.0 if inside else 0.0


def affinity_from_counts(counts: dict, alpha: float = 3.0) -> dict:
    """Share of a user's past clicks per category, smoothed towards the uniform prior."""
    n = sum(counts.values())
    return {c: (counts.get(c, 0) + alpha * PRIOR) / (n + alpha) for c in CATEGORIES}


def featurize(d: dict, *, radius: int, budget: int | None, minute: int, affinity: dict | None) -> list[float]:
    """Feature vector of one deal in one context. All features are in [0, 1]."""
    price = d["price"]
    old = d.get("old_price")
    budget = budget or 1200
    discount = (old - price) / old if old else 0.0
    cheap = max(0.0, 1.0 - price / budget)
    in_budget = 1.0 if price <= budget else 0.0
    close = max(0.0, 1.0 - float(d["distance_m"]) / max(radius, 1))
    popular = min(1.0, math.log1p(d.get("upvotes") or 0) / math.log1p(50))
    r = d.get("rating")
    rating = min(1.0, max(0.0, (float(r) - 3.0) / 2.0)) if r is not None else 0.5
    is_open = open_at(d.get("venue_hours") or d.get("hours"), minute)
    aff = (affinity or {}).get(d.get("category"), PRIOR)
    box = 1.0 if d.get("deal_type") == "surprise_box" else 0.0
    hh = 1.0 if d.get("deal_type") == "happy_hour" else 0.0
    lunch_meal = 1.0 if (12 * 60 <= minute < 15 * 60 and d.get("category") in MEAL_CATEGORIES) else 0.0
    return [discount, cheap, in_budget, close, popular, rating, is_open, aff, box, hh, lunch_meal]


def _sigmoid(z):
    return 1.0 / (1.0 + np.exp(-np.clip(z, -35, 35)))


# ================================================================ model
class LogisticRanker:
    """Pointwise logistic-regression click model, fitted with IRLS (Newton-Raphson) and L2 penalty."""

    algo = "logistic_regression_irls"

    def __init__(self, use_position: bool = True):
        self.use_position = use_position
        self.bias = 0.0
        self.weights = np.zeros(len(FEATURES))
        self.pos_weights = np.zeros(POS_LEVELS)
        self.means = np.zeros(len(FEATURES))
        self.iterations = 0

    @staticmethod
    def _pos_onehot(P: np.ndarray) -> np.ndarray:
        oh = np.zeros((len(P), POS_LEVELS))
        for j in range(POS_LEVELS):
            oh[:, j] = (np.minimum(P, POS_LEVELS) == j + 1)
        return oh

    def _design(self, X: np.ndarray, P: np.ndarray | None) -> np.ndarray:
        cols = [np.ones((len(X), 1)), X]
        if self.use_position:
            cols.append(self._pos_onehot(P if P is not None else np.zeros(len(X))))
        return np.hstack(cols)

    def fit(self, X, y, P=None, l2: float = 1.0, max_iter: int = 50, tol: float = 1e-7) -> "LogisticRanker":
        X = np.asarray(X, dtype=float)
        y = np.asarray(y, dtype=float)
        P = np.asarray(P if P is not None else np.zeros(len(X)), dtype=float)
        A = self._design(X, P)
        w = np.zeros(A.shape[1])
        reg = np.full(A.shape[1], l2)
        reg[0] = 0.0                                  # the intercept is not penalised
        for it in range(1, max_iter + 1):
            p = _sigmoid(A @ w)
            grad = A.T @ (p - y) + reg * w
            h = A.T @ (A * (p * (1 - p))[:, None]) + np.diag(reg) + 1e-9 * np.eye(A.shape[1])
            step = np.linalg.solve(h, grad)
            w -= step
            self.iterations = it
            if np.max(np.abs(step)) < tol:
                break
        nf = len(FEATURES)
        self.bias = float(w[0])
        self.weights = w[1:1 + nf]
        self.pos_weights = w[1 + nf:] if self.use_position else np.zeros(POS_LEVELS)
        self.means = X.mean(axis=0) if len(X) else np.zeros(nf)
        return self

    def predict_proba(self, X, P=None) -> np.ndarray:
        """Click probability. Without P every item is scored as if shown at the first position."""
        X = np.asarray(X, dtype=float)
        z = self.bias + X @ self.weights
        if self.use_position and P is not None:
            z = z + self._pos_onehot(np.asarray(P, dtype=float)) @ self.pos_weights
        return _sigmoid(z)

    def contributions(self, x) -> list[tuple[str, float]]:
        """Contribution of each feature to the log-odds compared with an average impression."""
        c = self.weights * (np.asarray(x, dtype=float) - self.means)
        return sorted(((FEATURES[i], float(c[i])) for i in range(len(FEATURES))), key=lambda t: -t[1])

    def to_payload(self) -> dict:
        return {"algo": self.algo, "features": list(FEATURES), "use_position": self.use_position,
                "bias": self.bias, "weights": [float(v) for v in self.weights],
                "pos_weights": [float(v) for v in self.pos_weights], "means": [float(v) for v in self.means],
                "iterations": self.iterations}

    @classmethod
    def from_payload(cls, p: dict) -> "LogisticRanker":
        if list(p.get("features", [])) != list(FEATURES):
            raise ValueError("feature set changed, the model must be retrained")
        m = cls(use_position=bool(p.get("use_position", True)))
        m.bias = float(p["bias"])
        m.weights = np.array(p["weights"], dtype=float)
        m.pos_weights = np.array(p.get("pos_weights") or [0.0] * POS_LEVELS, dtype=float)
        m.means = np.array(p.get("means") or [0.0] * len(FEATURES), dtype=float)
        m.iterations = int(p.get("iterations", 0))
        return m


# ================================================================ simulator
def _random_user(rng: random.Random) -> dict:
    ang, dist = rng.uniform(0, 2 * math.pi), 1200 * math.sqrt(rng.random())
    lat = CAMPUS[0] + dist * math.cos(ang) / 111320
    lon = CAMPUS[1] + dist * math.sin(ang) / (111320 * math.cos(math.radians(CAMPUS[0])))
    hour = rng.choices(list(HOUR_WEIGHTS), weights=list(HOUR_WEIGHTS.values()))[0]
    taste = rng.choices(CATEGORIES, weights=TASTE_SHARES)[0]
    counts: dict[str, int] = {}
    for _ in range(0 if rng.random() < 0.3 else rng.randint(1, 8)):     # 30 % are new users without history
        c = taste if rng.random() < 0.7 else rng.choice(CATEGORIES)
        counts[c] = counts.get(c, 0) + 1
    return {"lat": lat, "lon": lon, "radius": rng.choice((800, 1000, 1500, 2000)),
            "budget": rng.choice((800, 1000, 1200, 1500, 2000, 2500, 3000)),
            "minute": hour * 60 + rng.randrange(60), "taste": taste, "affinity": affinity_from_counts(counts)}


def simulate(catalog: list[dict], n_sessions: int = 4000, seed: int = 42) -> list[dict]:
    """Synthetic search sessions around the campus.

    For every session: a random student (location, radius, budget, time, favourite category, click history),
    the candidate deals in the radius, their hidden attractiveness gamma = sigmoid(true utility), the formula
    order shown to the user (logging policy) and clicks drawn from the position-based model
    P(click) = examination(position) * gamma.
    """
    rng = random.Random(seed)
    sessions: list[dict] = []
    attempts = 0
    while len(sessions) < n_sessions and attempts < n_sessions * 20:
        attempts += 1
        u = _random_user(rng)
        cands = []
        for d in catalog:
            dist = haversine_m(u["lat"], u["lon"], d["lat"], d["lon"])
            if dist <= u["radius"]:
                cands.append({**d, "distance_m": dist})
        if len(cands) < 3:
            continue
        ranking.enrich(cands, u["radius"])            # formula score, exactly as /deals/nearby computes it
        X = [featurize(c, radius=u["radius"], budget=u["budget"], minute=u["minute"], affinity=u["affinity"])
             for c in cands]
        gamma = []
        for c, x in zip(cands, X):
            f = dict(zip(FEATURES, x))
            f["taste"] = 1.0 if c["category"] == u["taste"] else 0.0
            util = TRUE_BIAS + sum(w * f[k] for k, w in TRUE_WEIGHTS.items()) + rng.gauss(0.0, 0.3)
            gamma.append(1.0 / (1.0 + math.exp(-util)))
        order = sorted(range(len(cands)), key=lambda i: -cands[i]["score"])
        pos = [-1] * len(cands)
        click = [0] * len(cands)
        for p, i in enumerate(order[:TOP_K]):
            pos[i] = p
            click[i] = 1 if rng.random() < EXAMINATION[p] * gamma[i] else 0
        sessions.append({"X": X, "gamma": gamma, "formula": [c["score"] for c in cands], "pos": pos,
                         "click": click, "affinity": u["affinity"], "taste": u["taste"]})
    return sessions


def impressions(sessions: list[dict]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Shown items only: features, click labels and positions (what a real log would contain)."""
    X, y, P = [], [], []
    for s in sessions:
        for x, c, p in zip(s["X"], s["click"], s["pos"]):
            if p >= 0:
                X.append(x)
                y.append(c)
                P.append(p)
    return np.array(X, dtype=float).reshape(-1, len(FEATURES)), np.array(y, dtype=float), np.array(P, dtype=float)


# ================================================================ metrics
def ndcg_at(scores, gains, k: int) -> float:
    """NDCG@k with linear gains (Jarvelin and Kekalainen, 2002). Ties are broken by item order."""
    order = sorted(range(len(scores)), key=lambda i: -scores[i])[:k]
    dcg = sum(gains[i] / math.log2(r + 2) for r, i in enumerate(order))
    ideal = sorted(gains, reverse=True)[:k]
    idcg = sum(g / math.log2(r + 2) for r, g in enumerate(ideal))
    return dcg / idcg if idcg > 0 else 0.0


def roc_auc(scores, labels) -> float:
    """Area under the ROC curve via the Mann-Whitney U statistic (average ranks for ties)."""
    s = np.asarray(scores, dtype=float)
    y = np.asarray(labels, dtype=float)
    n_pos, n_neg = y.sum(), len(y) - y.sum()
    if n_pos == 0 or n_neg == 0:
        return float("nan")
    order = s.argsort(kind="mergesort")
    ranks = np.empty(len(s))
    sorted_s = s[order]
    i = 0
    while i < len(s):
        j = i
        while j + 1 < len(s) and sorted_s[j + 1] == sorted_s[i]:
            j += 1
        ranks[order[i:j + 1]] = (i + j) / 2.0 + 1.0
        i = j + 1
    return float((ranks[y == 1].sum() - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg))


def log_loss(p, y) -> float:
    p = np.clip(np.asarray(p, dtype=float), 1e-9, 1 - 1e-9)
    y = np.asarray(y, dtype=float)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def ranking_metrics(sessions: list[dict], scorer) -> dict:
    """Mean NDCG@5, NDCG@10, Precision@3 (gamma >= 0.5 counts as relevant) and MRR of the best deal."""
    n5 = n10 = p3 = mrr = 0.0
    for s in sessions:
        sc = scorer(s)
        g = s["gamma"]
        n5 += ndcg_at(sc, g, 5)
        n10 += ndcg_at(sc, g, 10)
        top = sorted(range(len(sc)), key=lambda i: -sc[i])
        p3 += sum(1 for i in top[:3] if g[i] >= 0.5) / 3.0
        best = max(range(len(g)), key=lambda i: g[i])
        mrr += 1.0 / (top.index(best) + 1)
    n = max(len(sessions), 1)
    return {"ndcg@5": round(n5 / n, 4), "ndcg@10": round(n10 / n, 4),
            "precision@3": round(p3 / n, 4), "mrr": round(mrr / n, 4)}


# ================================================================ training pipeline
def train_evaluate(catalog: list[dict], real: tuple | None = None, n_sessions: int = 4000,
                   seed: int = 42, l2: float = 1.0) -> tuple[LogisticRanker, dict]:
    """Simulate, split sessions 80/20, fit the model and baselines, compare them on the held-out part."""
    t0 = time.perf_counter()
    sessions = simulate(catalog, n_sessions=n_sessions, seed=seed)
    if len(sessions) < 50:
        raise ValueError("not enough deals around the campus to build training sessions")
    rng = random.Random(seed + 1)
    rng.shuffle(sessions)
    cut = int(len(sessions) * 0.8)
    train, test = sessions[:cut], sessions[cut:]

    X, y, P = impressions(train)
    n_sim = len(y)
    n_real = n_real_clicks = 0
    if real is not None and len(real[1]):
        X = np.vstack([X, real[0]])
        y = np.concatenate([y, real[1]])
        P = np.concatenate([P, real[2]])
        n_real, n_real_clicks = int(len(real[1])), int(real[1].sum())

    model = LogisticRanker(use_position=True).fit(X, y, P, l2=l2)
    naive = LogisticRanker(use_position=False).fit(X, y, None, l2=l2)

    def model_scorer(m, personal=True):
        def f(s):
            Xs = np.array(s["X"], dtype=float)
            if not personal:
                Xs[:, FEATURES.index("affinity")] = PRIOR
            return list(m.predict_proba(Xs))
        return f

    rnd = random.Random(seed + 2)
    rankers = {
        "formula": lambda s: s["formula"],
        "ml": model_scorer(model),
        "ml_no_position_correction": model_scorer(naive),
        "ml_no_personalization": model_scorer(model, personal=False),
        "random": lambda s: [rnd.random() for _ in s["gamma"]],
    }
    metrics = {name: ranking_metrics(test, f) for name, f in rankers.items()}

    Xt, yt, Pt = impressions(test)
    ft = np.array([sc for s in test for sc, p in zip(s["formula"], s["pos"]) if p >= 0], dtype=float)
    pm = model.predict_proba(Xt, Pt)
    pn = naive.predict_proba(Xt)
    metrics["formula"]["auc"] = round(roc_auc(ft, yt), 4)
    metrics["ml"]["auc"] = round(roc_auc(pm, yt), 4)
    metrics["ml"]["log_loss"] = round(log_loss(pm, yt), 4)
    metrics["ml_no_position_correction"]["auc"] = round(roc_auc(pn, yt), 4)
    metrics["ml_no_position_correction"]["log_loss"] = round(log_loss(pn, yt), 4)

    true_vec = [TRUE_WEIGHTS["taste" if k == "affinity" else k] for k in FEATURES]
    corr = float(np.corrcoef(model.weights, true_vec)[0, 1])
    lift = metrics["ml"]["ndcg@5"] - metrics["formula"]["ndcg@5"]
    report = {
        "algo": model.algo,
        "features": list(FEATURES),
        "seed": seed,
        "l2": l2,
        "sessions": len(sessions),
        "train_sessions": len(train),
        "test_sessions": len(test),
        "train_impressions": int(len(y)),
        "train_clicks": int(y.sum()),
        "train_ctr": round(float(y.mean()), 4) if len(y) else 0.0,
        "simulated_impressions": n_sim,
        "real_impressions": n_real,
        "real_clicks": n_real_clicks,
        "test_impressions": int(len(yt)),
        "iterations": model.iterations,
        "metrics": metrics,
        "ndcg5_lift": round(lift, 4),
        "ndcg5_lift_pct": round(100 * lift / metrics["formula"]["ndcg@5"], 1) if metrics["formula"]["ndcg@5"] else None,
        "weight_correlation_with_truth": round(corr, 3),
        "weights": {k: round(float(v), 3) for k, v in zip(FEATURES, model.weights)},
        "position_weights": [round(float(v), 3) for v in model.pos_weights],
        "bias": round(model.bias, 3),
        "promoted": metrics["ml"]["ndcg@5"] >= metrics["formula"]["ndcg@5"],
        "seconds": round(time.perf_counter() - t0, 2),
    }
    return model, report


def real_impressions(rows: list[dict]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Features of logged impressions from interaction_events (see db.ml_real_impressions)."""
    X, y, P = [], [], []
    for r in rows:
        minute = minute_of(r["created_at"]) if r.get("created_at") else 13 * 60
        X.append(featurize(r, radius=r.get("radius") or 800, budget=r.get("budget") or 1200,
                           minute=minute, affinity=None))
        y.append(1.0 if r.get("clicked") else 0.0)
        P.append(float(r.get("position") or 0))
    return np.array(X, dtype=float).reshape(-1, len(FEATURES)), np.array(y, dtype=float), np.array(P, dtype=float)


# ================================================================ serving
def rerank(deals: list[dict], *, radius: int, budget: int | None, affinity: dict | None,
           minute: int | None = None, model: LogisticRanker | None = None) -> list[dict]:
    """Adds ml_score (0..100) and ml_why (top positive feature contributions), sorts by ml_score."""
    m = model or ACTIVE
    if m is None or not deals:
        return deals
    minute = minute_now() if minute is None else minute
    X = np.array([featurize(d, radius=radius, budget=budget, minute=minute, affinity=affinity) for d in deals])
    probs = m.predict_proba(X)
    for d, x, p in zip(deals, X, probs):
        d["ml_score"] = round(100 * float(p), 1)
        d["ml_why"] = [[k, round(c, 2)] for k, c in m.contributions(x) if c > 0.05][:3]
    deals.sort(key=lambda d: -d["ml_score"])
    return deals


def public_info() -> dict:
    """What /ml/model shows: the active model, its offline metrics and coefficients."""
    if ACTIVE is None or ACTIVE_INFO is None:
        return {"active": False, "ranker": "formula", "labels": FEATURE_LABELS}
    rep = ACTIVE_INFO["report"]
    return {
        "active": True,
        "ranker": "ml",
        "model_id": ACTIVE_INFO.get("id"),
        "trained_at": ACTIVE_INFO.get("created_at"),
        "algo": rep.get("algo"),
        "labels": FEATURE_LABELS,
        "labels_en": FEATURE_LABELS_EN,
        **{k: rep.get(k) for k in ("sessions", "train_impressions", "train_ctr", "real_impressions",
                                   "real_clicks", "test_sessions", "metrics", "ndcg5_lift", "ndcg5_lift_pct",
                                   "weight_correlation_with_truth", "weights", "position_weights", "bias",
                                   "promoted", "seconds", "seed")},
    }


def _activate(model: LogisticRanker, info: dict) -> None:
    global ACTIVE, ACTIVE_INFO
    ACTIVE, ACTIVE_INFO = model, info


async def train(n_sessions: int = 4000, seed: int = 42, include_real: bool = True) -> dict:
    """Train on the current catalog (+ real logged impressions), save, promote if it beats the formula."""
    from . import db
    async with _train_lock:
        catalog = await db.ml_catalog()
        real = None
        if include_real:
            rows = await db.ml_real_impressions(50000)
            if rows:
                real = real_impressions(rows)
        model, report = await asyncio.to_thread(train_evaluate, catalog, real, n_sessions, seed)
        saved = await db.ml_save_model(model.algo, model.to_payload(), report, active=report["promoted"])
        if report["promoted"]:
            _activate(model, {"id": saved["id"], "created_at": saved["created_at"], "report": report})
        log.warning("ML model #%s trained: NDCG@5 formula=%.3f ml=%.3f, promoted=%s",
                    saved["id"], report["metrics"]["formula"]["ndcg@5"], report["metrics"]["ml"]["ndcg@5"],
                    report["promoted"])
        return {"id": saved["id"], "created_at": saved["created_at"], **report}


async def startup() -> None:
    """Load the active model from the database; train the first one if there is none yet."""
    from . import db
    if db.pool is None:
        return
    row = await db.ml_load_active()
    if row:
        try:
            _activate(LogisticRanker.from_payload(row["payload"]),
                      {"id": row["id"], "created_at": row["created_at"], "report": row["metrics"]})
            return
        except (KeyError, ValueError) as e:
            log.warning("Stored ML model is not compatible (%s), retraining", e)
    await train()


def _cli() -> None:
    """docker compose exec api python -m app.ml   -> trains on the live catalog and prints the report."""
    import json
    import sys

    from . import cache, db

    async def run():
        await db.init_db()
        await cache.init_cache()
        try:
            n = int(sys.argv[1]) if len(sys.argv) > 1 else 4000
            rep = await train(n_sessions=n)
            print(json.dumps({k: v for k, v in rep.items() if k != "features"}, ensure_ascii=False,
                             indent=2, default=str))
        finally:
            await cache.close_cache()
            await db.close_db()

    asyncio.run(run())


if __name__ == "__main__":
    _cli()
