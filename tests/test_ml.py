"""Tests of the Learning-to-Rank module (app/ml.py): features, model, simulator, metrics, serving."""
import math
import random
import unittest

import numpy as np

from app import ml


def catalog(n: int = 12, seed: int = 7) -> list[dict]:
    """Small fake catalog of deals around the campus (no database needed)."""
    rng = random.Random(seed)
    cats = ["canteen", "fastfood", "cafe", "coffee", "bakery", "fastfood"]
    out = []
    for i in range(n):
        price = rng.choice([600, 800, 1000, 1500, 1800, 2500, 3200])
        old = price + rng.choice([0, 200, 400, 900]) or None
        out.append({
            "id": i + 1, "title": f"Deal {i}", "venue_name": f"Venue {i}", "category": cats[i % len(cats)],
            "price": price, "old_price": old if old != price else None, "upvotes": rng.randint(0, 30),
            "rating": rng.choice([3.7, 4.2, 4.6, 4.8, 5.0, None]),
            "venue_hours": rng.choice(["08:00-20:00", "10:00-01:00", "07:00-19:00", None]),
            "deal_type": rng.choice(["regular", "regular", "surprise_box", "happy_hour"]),
            "lat": ml.CAMPUS[0] + rng.uniform(-0.004, 0.004),
            "lon": ml.CAMPUS[1] + rng.uniform(-0.005, 0.005),
        })
    return out


class FeatureTests(unittest.TestCase):
    def test_features_are_bounded(self):
        d = {"price": 900, "old_price": 1200, "distance_m": 300, "upvotes": 12, "rating": 4.6,
             "venue_hours": "08:00-20:00", "category": "canteen", "deal_type": "surprise_box"}
        x = ml.featurize(d, radius=1000, budget=1200, minute=13 * 60, affinity=None)
        self.assertEqual(len(x), len(ml.FEATURES))
        self.assertTrue(all(0.0 <= v <= 1.0 for v in x))
        f = dict(zip(ml.FEATURES, x))
        self.assertAlmostEqual(f["discount"], 0.25)
        self.assertAlmostEqual(f["close"], 0.7)
        self.assertEqual(f["in_budget"], 1.0)
        self.assertEqual(f["open_now"], 1.0)
        self.assertEqual(f["lunch_meal"], 1.0)
        self.assertEqual(f["box"], 1.0)
        self.assertAlmostEqual(f["affinity"], ml.PRIOR)

    def test_opening_hours_cross_midnight_and_unknown(self):
        self.assertEqual(ml.open_at("10:00-01:00", 30), 1.0)          # 00:30 is still open
        self.assertEqual(ml.open_at("10:00-01:00", 5 * 60), 0.0)
        self.assertEqual(ml.open_at("08:00-20:00", 21 * 60), 0.0)
        self.assertEqual(ml.open_at(None, 600), 0.5)

    def test_affinity_is_smoothed_distribution(self):
        a = ml.affinity_from_counts({"canteen": 6, "cafe": 1})
        self.assertAlmostEqual(sum(a.values()), 1.0)
        self.assertGreater(a["canteen"], a["cafe"])
        self.assertGreater(a["coffee"], 0.0)
        self.assertTrue(all(abs(v - ml.PRIOR) < 1e-9 for v in ml.affinity_from_counts({}).values()))

    def test_haversine_known_distance(self):
        # 0.001 degree of latitude is about 111 m
        self.assertAlmostEqual(ml.haversine_m(43.0, 76.0, 43.001, 76.0), 111.2, delta=0.5)


class ModelTests(unittest.TestCase):
    def test_irls_recovers_signs_of_known_weights(self):
        rng = np.random.default_rng(0)
        X = rng.random((4000, len(ml.FEATURES)))
        true = np.linspace(-1.5, 2.0, len(ml.FEATURES))
        y = (rng.random(4000) < 1 / (1 + np.exp(-(X @ true - 0.5)))).astype(float)
        m = ml.LogisticRanker(use_position=False).fit(X, y, l2=0.1)
        self.assertGreater(np.corrcoef(m.weights, true)[0, 1], 0.9)
        self.assertGreater(m.iterations, 1)
        self.assertLess(m.iterations, 50)

    def test_payload_roundtrip(self):
        rng = np.random.default_rng(1)
        X = rng.random((300, len(ml.FEATURES)))
        y = (rng.random(300) < 0.3).astype(float)
        P = rng.integers(0, 10, 300)
        m = ml.LogisticRanker().fit(X, y, P)
        m2 = ml.LogisticRanker.from_payload(m.to_payload())
        np.testing.assert_allclose(m.predict_proba(X), m2.predict_proba(X))
        bad = m.to_payload()
        bad["features"] = ["x"]
        with self.assertRaises(ValueError):
            ml.LogisticRanker.from_payload(bad)

    def test_position_bias_is_learned_as_negative(self):
        # clicks depend only on position: the position weights must absorb it, feature weights stay ~0
        rng = np.random.default_rng(2)
        X = rng.random((6000, len(ml.FEATURES)))
        P = rng.integers(0, 10, 6000)
        exam = np.array(ml.EXAMINATION)[P]
        y = (rng.random(6000) < 0.5 * exam).astype(float)
        m = ml.LogisticRanker().fit(X, y, P, l2=0.1)
        self.assertTrue(all(w < 0 for w in m.pos_weights))
        self.assertLess(np.max(np.abs(m.weights)), 0.35)


class MetricTests(unittest.TestCase):
    def test_ndcg_perfect_and_reversed(self):
        gains = [0.9, 0.5, 0.1]
        self.assertAlmostEqual(ml.ndcg_at([3, 2, 1], gains, 3), 1.0)
        self.assertLess(ml.ndcg_at([1, 2, 3], gains, 3), 1.0)
        self.assertEqual(ml.ndcg_at([1, 2], [0, 0], 2), 0.0)

    def test_auc(self):
        self.assertAlmostEqual(ml.roc_auc([0.1, 0.4, 0.35, 0.8], [0, 0, 1, 1]), 0.75)
        self.assertAlmostEqual(ml.roc_auc([1, 2, 3], [0, 1, 1]), 1.0)
        self.assertAlmostEqual(ml.roc_auc([0.5, 0.5], [0, 1]), 0.5)
        self.assertTrue(math.isnan(ml.roc_auc([1, 2], [1, 1])))


class SimulationTests(unittest.TestCase):
    def test_simulation_is_reproducible_and_position_biased(self):
        cat = catalog()
        a = ml.simulate(cat, n_sessions=300, seed=3)
        b = ml.simulate(cat, n_sessions=300, seed=3)
        self.assertEqual([s["click"] for s in a], [s["click"] for s in b])
        X, y, P = ml.impressions(a)
        self.assertGreater(len(y), 900)
        ctr_top = y[P == 0].mean()
        ctr_low = y[P >= 5].mean()
        self.assertGreater(ctr_top, ctr_low)            # users click the first position more often
        self.assertTrue(0.03 < y.mean() < 0.6)

    def test_trained_model_beats_formula_and_random(self):
        model, rep = ml.train_evaluate(catalog(), n_sessions=1500, seed=5)
        m = rep["metrics"]
        self.assertGreater(m["ml"]["ndcg@5"], m["formula"]["ndcg@5"])
        self.assertGreater(m["formula"]["ndcg@5"], m["random"]["ndcg@5"])
        self.assertGreater(m["ml"]["auc"], 0.6)
        self.assertTrue(rep["promoted"])
        self.assertGreater(rep["weight_correlation_with_truth"], 0.5)
        self.assertEqual(rep["train_sessions"] + rep["test_sessions"], rep["sessions"])

    def test_real_impressions_are_added_to_training(self):
        rows = [{"price": 900, "old_price": 1200, "distance_m": 200, "upvotes": 3, "rating": 4.5,
                 "venue_hours": "08:00-20:00", "category": "cafe", "deal_type": "regular",
                 "radius": 800, "budget": 1200, "position": p % 5, "clicked": p % 3 == 0} for p in range(30)]
        real = ml.real_impressions(rows)
        self.assertEqual(real[0].shape, (30, len(ml.FEATURES)))
        _, rep = ml.train_evaluate(catalog(), real=real, n_sessions=400, seed=9)
        self.assertEqual(rep["real_impressions"], 30)
        self.assertEqual(rep["real_clicks"], 10)


class ServingTests(unittest.TestCase):
    def test_rerank_sorts_by_ml_score_and_explains(self):
        model, _ = ml.train_evaluate(catalog(), n_sessions=800, seed=11)
        deals = [dict(d, distance_m=100 + 60 * i) for i, d in enumerate(catalog(6))]
        out = ml.rerank(deals, radius=1000, budget=1200, affinity=None, minute=13 * 60, model=model)
        scores = [d["ml_score"] for d in out]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertTrue(all(0 <= s <= 100 for s in scores))
        for d in out:
            for key, contrib in d["ml_why"]:
                self.assertIn(key, ml.FEATURES)
                self.assertGreater(contrib, 0)

    def test_rerank_without_model_keeps_order(self):
        saved = ml.ACTIVE
        ml.ACTIVE = None
        try:
            deals = [{"id": 1}, {"id": 2}]
            self.assertEqual(ml.rerank(deals, radius=500, budget=None, affinity=None), deals)
            self.assertFalse(ml.public_info()["active"])
        finally:
            ml.ACTIVE = saved


if __name__ == "__main__":
    unittest.main()
