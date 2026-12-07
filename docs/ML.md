# ML ranking in Tiimdi (Learning-to-Rank)

Code: `app/ml.py`, tests: `tests/test_ml.py`, experiment: `scripts/ml_experiment.py`.

## Problem

The formula in `app/ranking.py` uses hand-picked weights: `0.35·discount + 0.25·cheapness + 0.25·proximity + 0.15·upvotes`.
It does not know that a student cares whether the venue is open right now, whether the price fits their budget and
which categories they like. The ML model learns these weights from behavior: which deals were opened, saved and confirmed.

## Model

- **Pointwise click model:** logistic regression `P(click | deal, context) = σ(w·x + b + β_pos)`.
- **Training:** Newton's method (IRLS) with L2 regularization (λ = 1, the intercept is not penalized), NumPy only.
  It converges in 6 iterations; training on 30k impressions takes about 1.6 s.
- **11 features** (all in the 0..1 range):

| Feature | How it is computed |
|---|---|
| discount | (old price − price) / old price |
| cheap | max(0, 1 − price / budget), default budget 1200 ₸ |
| in_budget | 1 if price ≤ budget |
| close | max(0, 1 − distance / radius) |
| popular | log(1 + upvotes) / log(51) |
| rating | (rating − 3) / 2; no rating: 0.5 |
| open_now | the venue is open now according to its opening hours (past midnight too); unknown: 0.5 |
| affinity | the category's share of the user's clicks/saves/upvotes over 90 days, smoothed with α = 3 towards 1/6 |
| box | "surprise box" format |
| happy_hour | "happy hour" format |
| lunch_meal | 12:00–15:00 and a canteen / fast food / cafe category |

- **Position-bias correction:** during training, display positions 2, 3, 4, 5 and 6+ (relative to the first one) enter
  the model as separate β_pos features. At serving time every deal is scored as if it were at position 1. This way the
  model separates "clicked because it was on top" from "clicked because the deal is good"
  (Joachims et al., 2017; Craswell et al., 2008).
- **Personalization:** the affinity feature is taken by `user_id` (logged-in user) or by the anonymous
  `X-Device-Id` (guest) from the `interaction_events` table.
- **Explanation:** for every deal the contributions `w_i·(x_i − mean_i)` are computed; the three largest positive ones
  are shown on the card ("your favorite category", "open now", "fits your budget").

## Data

1. **Real events.** The client writes an impression with its position and context (coordinates, radius, budget) to
   `interaction_events`. An impression counts as positive if the same client clicked, saved or upvoted that deal
   within 30 minutes.
2. **Session simulation** while there are few real users (cold start). Every session: a student within 1.2 km of the
   campus, with their own radius, budget, favorite category and time of day (lunch 12–15 h is 3 times more likely).
   The list is built by the formula (the current logging policy), and clicks come from a position-based model:
   `P(click) = P(position k is examined) · σ(true utility)`, examination probabilities 1.00, 0.72, 0.55, 0.44 …
   The true weights are hidden from the model and are used only to measure quality.

The model report states the simulation honestly (`simulated_impressions`, `real_impressions`). As soon as real
impressions with context appear, they are added to training automatically.

## How the model gets into the product

- On API start the active model is loaded from the `ml_models` table; if there is none, a new one is trained.
- `POST /admin/ml/train` (admin only, the "Retrain model" button in the dashboard) trains a challenger model.
- **Champion/challenger:** the challenger goes live only if its NDCG@5 on the held-out 20% of sessions is not lower
  than the formula's. Otherwise it is stored in the history and the ranking stays as it was.
- `GET /deals/nearby?sort=ml` re-ranks the candidates from PostGIS. Without an active model the formula is used;
  the `ranker` field of the response shows which one ranked the list.

**Showcase note:** the session simulator needs a catalog of active deals. With the header-only `data/*.csv` files
of this repository there is nothing to train on, so the API starts with the formula and `sort=ml` falls back to it.
Add venues and deals (CSV or API), then call `POST /admin/ml/train`.

## Results (the authors' catalog of 12 real deals, not published here; 4000 sessions, 5 seeds, mean ± std)

| Ranking | NDCG@5 | NDCG@10 | Precision@3 | MRR | ROC-AUC |
|---|---|---|---|---|---|
| Random order | 0.715 ± 0.003 | 0.829 ± 0.002 | 0.583 ± 0.005 | 0.284 ± 0.003 | — |
| Formula (v0.23) | 0.919 ± 0.003 | 0.952 ± 0.001 | 0.838 ± 0.008 | 0.816 ± 0.013 | 0.761 ± 0.007 |
| ML without position correction | 0.960 ± 0.002 | 0.975 ± 0.001 | 0.889 ± 0.008 | 0.837 ± 0.009 | 0.816 ± 0.008 |
| ML without personalization | 0.964 ± 0.002 | 0.979 ± 0.001 | 0.901 ± 0.009 | 0.837 ± 0.009 | — |
| **ML (full model)** | **0.976 ± 0.002** | **0.986 ± 0.001** | **0.906 ± 0.008** | **0.844 ± 0.009** | **0.827 ± 0.008** |

- NDCG@5 gain over the formula: **+6.3% ± 0.5%**. Both parts of the model help: without the position correction or
  without personalization the quality drops.
- **Learning curve:** 250 sessions (about 1,900 impressions) already give NDCG@5 0.974; after that quality barely grows.
  For 12 deals a small pilot is enough for the model.
- **Catalog size** (synthetic catalogs): 12 / 50 / 200 deals give an NDCG@5 gain of +11.0% / +12.6% / +9.8%, and the
  correlation of the learned weights with the true ones is 0.84 / 0.91 / 0.84.

### Why the "popularity" weight can be negative

The live catalog has only 12 deals, and upvotes are strongly tied to rating (feature correlation +0.75) and to opening
hours (+0.60). The model cannot separate their contributions and gives them to rating and "open now", while the
popularity weight hovers around zero (from −0.5 to +0.04 across seeds). This does not affect ranking quality, and with
a larger catalog the weights are recovered more accurately (correlation with the truth 0.91 on 50 deals).

## Limitations

- Most of the training data is simulated: the model shows that the approach works and is built into the product,
  but the real gain has to be confirmed with an A/B test during a pilot (`docs/ROADMAP.md`, stage 2).
- A pointwise model ignores how deals in one list affect each other; next step: pairwise/listwise
  (LambdaMART) and inverse propensity weighting.

## How to reproduce

```bash
docker compose exec api python -m app.ml 4000                     # train, save to ml_models, print the report
docker compose exec api python scripts/ml_experiment.py > ml.json  # all tables of this file
docker compose exec api python -m unittest tests.test_ml -v       # 14 tests of the module
```
