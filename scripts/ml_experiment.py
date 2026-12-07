"""Offline experiment for the diploma: formula vs Learning-to-Rank model (app/ml.py).

Run inside the container (the output is JSON, used for the tables and charts in the thesis):
    docker compose exec api python scripts/ml_experiment.py > ml_experiment.json

1. Live catalog, 5 seeds x 4000 sessions: mean and standard deviation of every metric for every ranker.
2. Learning curve on the live catalog: how quality grows with the number of training sessions.
3. Catalog size: synthetic catalogs of 12, 50 and 200 deals, to show how parameter recovery improves
   when deal-level features are less collinear.
"""
import asyncio
import json
import os
import random
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import db, ml  # noqa: E402

SEEDS = (1, 2, 3, 4, 5)
RANKERS = ("formula", "ml", "ml_no_position_correction", "ml_no_personalization", "random")


def synthetic_catalog(n: int, seed: int) -> list[dict]:
    rng = random.Random(seed)
    cats = ("canteen", "fastfood", "cafe", "coffee", "bakery", "grocery")
    out = []
    for i in range(n):
        price = rng.choice((500, 700, 900, 1200, 1500, 1800, 2200, 2800, 3500))
        old = price + rng.choice((0, 0, 200, 400, 700, 1200))
        out.append({
            "id": i + 1, "title": f"deal {i}", "venue_name": f"venue {i}", "category": rng.choice(cats),
            "price": price, "old_price": old if old > price else None, "upvotes": rng.randint(0, 40),
            "rating": rng.choice((3.5, 3.9, 4.2, 4.5, 4.7, 4.9, None)),
            "venue_hours": rng.choice(("08:00-20:00", "10:00-01:00", "07:00-19:00", "09:00-18:00", None)),
            "deal_type": rng.choice(("regular", "regular", "regular", "surprise_box", "happy_hour")),
            "lat": ml.CAMPUS[0] + rng.uniform(-0.008, 0.008),
            "lon": ml.CAMPUS[1] + rng.uniform(-0.011, 0.011),
        })
    return out


def summarize(reports: list[dict]) -> dict:
    out = {}
    for r in RANKERS:
        out[r] = {}
        for metric in ("ndcg@5", "ndcg@10", "precision@3", "mrr", "auc"):
            vals = [rep["metrics"][r][metric] for rep in reports if metric in rep["metrics"][r]]
            if vals:
                out[r][metric] = {"mean": round(statistics.mean(vals), 4),
                                  "std": round(statistics.stdev(vals), 4) if len(vals) > 1 else 0.0}
    out["weight_correlation_with_truth"] = {
        "mean": round(statistics.mean(rep["weight_correlation_with_truth"] for rep in reports), 3),
        "std": round(statistics.stdev(rep["weight_correlation_with_truth"] for rep in reports), 3)}
    out["ndcg5_lift_pct"] = {"mean": round(statistics.mean(rep["ndcg5_lift_pct"] for rep in reports), 2),
                             "std": round(statistics.stdev(rep["ndcg5_lift_pct"] for rep in reports), 2)}
    out["train_ctr"] = round(statistics.mean(rep["train_ctr"] for rep in reports), 4)
    out["train_impressions"] = round(statistics.mean(rep["train_impressions"] for rep in reports))
    out["seconds"] = round(statistics.mean(rep["seconds"] for rep in reports), 2)
    return out


async def main() -> None:
    await db.init_db()
    try:
        live = await db.ml_catalog()
    finally:
        await db.close_db()

    result = {"catalog_size": len(live), "seeds": list(SEEDS)}
    reports = [ml.train_evaluate(live, n_sessions=4000, seed=s)[1] for s in SEEDS]
    result["live_catalog"] = summarize(reports)
    result["live_catalog"]["weights_seed1"] = reports[0]["weights"]
    result["live_catalog"]["position_weights_seed1"] = reports[0]["position_weights"]

    curve = []
    for n in (250, 500, 1000, 2000, 4000, 8000):
        reps = [ml.train_evaluate(live, n_sessions=n, seed=s)[1] for s in SEEDS]
        curve.append({"sessions": n,
                      "ml_ndcg5": round(statistics.mean(r["metrics"]["ml"]["ndcg@5"] for r in reps), 4),
                      "ml_ndcg5_std": round(statistics.stdev(r["metrics"]["ml"]["ndcg@5"] for r in reps), 4),
                      "formula_ndcg5": round(statistics.mean(r["metrics"]["formula"]["ndcg@5"] for r in reps), 4)})
    result["learning_curve"] = curve

    sizes = []
    for n in (12, 50, 200):
        reps = [ml.train_evaluate(synthetic_catalog(n, seed=100 + s), n_sessions=4000, seed=s)[1] for s in SEEDS]
        sizes.append({"deals": n,
                      "formula_ndcg5": round(statistics.mean(r["metrics"]["formula"]["ndcg@5"] for r in reps), 4),
                      "ml_ndcg5": round(statistics.mean(r["metrics"]["ml"]["ndcg@5"] for r in reps), 4),
                      "lift_pct": round(statistics.mean(r["ndcg5_lift_pct"] for r in reps), 2),
                      "weight_correlation": round(statistics.mean(r["weight_correlation_with_truth"] for r in reps), 3)})
    result["catalog_size_study"] = sizes
    result["true_weights"] = ml.TRUE_WEIGHTS
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
