# Tiimdi: roadmap (after v0.24)

Where the project is now: a working MVP with a map, PostGIS search, formula-based ranking with an ML model on top,
a Redis cache, JWT and roles, business/moderator/admin dashboards, an AI chat and menu-from-photo. Real data exists for 10 venues near the campus
(not published in this repository); there are no users yet. Constraints: everything must be free, the diploma defense
is soon, and the topic includes AI/ML.

The plan is split into stages in order: each stage builds on the previous one.

---

## Stage 0. Before the defense (1–2 weeks)

| Task | Why | Effort |
|---|---|---|
| ✅ Done (v0.24): GitHub Actions: image build, 79 tests and a smoke test of the full stack on every push | "Are the tests in CI?" is a common committee question; free for this repository | — |
| ✅ Done (v0.25): new design, account deletion, privacy policy and terms, report and block for reviews, security headers, PWA; 85 tests | Needed for Google Play and the App Store (see `STORES.md`) | — |
| ✅ Done (v0.26): simpler interface, flat map without shop icons and with 3D only up close, support through Telegram and WhatsApp; 87 tests | Users found the old screens busy; old phones struggled with 3D | — |

---

## Stage 1. ML ranking (a strong thesis chapter) ✅ done in v0.24

> Implemented: logistic regression (IRLS) with position-bias correction and personalization, champion/challenger,
> `ml` sorting, explanations on the deal card, metrics in the admin dashboard. Details: [`ML.md`](ML.md).
> Still to do: LightGBM LambdaRank and evaluation on real pilot data (stage 2).

Today the order comes from the formula `0.35·discount + 0.25·cheapness + 0.25·proximity + 0.15·upvotes`, while the
`interaction_events` table already collects impressions, clicks, saves and upvotes together with position and score.
Next step: train a model on these events and compare it with the formula honestly.

1. **Dataset.** One row = one deal impression. Features: discount, price, price relative to budget, distance, upvotes,
   rating, deal type, category, hour and weekday, whether the venue is open. Label: was there a click/save.
2. **Model.** Logistic regression (explainable, the coefficients can be shown to the committee) and LightGBM LambdaRank.
3. **Offline evaluation.** NDCG@5, MAP, CTR@3 on held-out days: formula vs models. A position-bias correction is a must
   (items shown higher get more clicks even when they are worse): use `position` as a feature or inverse propensity weighting.
4. **Cold start.** While there are few events, the formula is used. The model switches on once a deal/venue has enough
   impressions. This alone is a good point for the defense.
5. **In the product.** The model is saved to a file, `ranking.py` loads it, and the admin panel shows "formula vs model" metrics.

If there are few real users, the data can be collected from classmates during a one-week pilot (stage 2), with the
sample size stated honestly in the thesis.

---

## Stage 2. Campus pilot (1–2 months)

- **Free hosting.** A free VPS (for example Oracle Cloud Always Free) or GitHub Student Developer Pack credits, running the
  same `docker compose`, Caddy for HTTPS, and Cloudflare (free plan) in front of it.
  Free-tier terms change: check them before choosing.
- **Server settings:** `DEMO_ACCOUNTS=0`, your own `ADMIN_USERNAME`/`ADMIN_PASSWORD`, `CORS_ORIGINS`, `TRUST_PROXY=1`,
  a new DB password, a daily `pg_dump` backup.
- **3–5 partner venues** near the campus: they manage their own deals through the dashboard, a moderator reviews them.
- **Pilot metrics:** weekly active users, deals per venue per week, share of confirmed prices, CTR of the results,
  "route" clicks, "wrong price" reports. These numbers then go into the thesis and into conversations with venues.
- **Legal minimum** (✅ policy, terms and consent at registration done in v0.25). The system stores emails, venue phone numbers and reviews, which are personal data.
  Before opening it to people, a privacy policy and consent at registration are needed
  (Law of the Republic of Kazakhstan "On Personal Data and Their Protection"). If venues are imported from OpenStreetMap,
  the source must be credited (ODbL license); 2GIS listings must not be copied (see `PRODUCT.md`).

---

## Stage 3. Product: what helps students and venues

**For students**
- **Telegram bot.** Telegram is very popular in Kazakhstan, and opening a bot is easier than installing a separate app.
  The bot sends "new deal nearby" and "combo of the day at 12:00" and answers with the same AI chat (`/ai/ask`).
  Cheaper and faster than a native app.
- **PWA** (✅ installable with an offline app shell in v0.25). Still open: offline cache of the last results.
- **Student verification** via the university email domain → separate "student" deals. This is valuable to venues:
  a precisely targeted audience.
- **Price freshness.** A "price confirmed 2 days ago" label, lower weight for old upvotes, automatic removal of deals
  nobody has confirmed for a long time. A "wrong price" button that goes straight to the moderator queue.

**For venues**
- **Surprise boxes against food waste.** The `surprise_box` type already exists. What is missing is reservation: a student
  reserves a box, gets a code and pays at the counter. No online payment needed, and the benefit is clear (less food thrown away).
- **Analytics that help sell:** impressions → opens → "route", best hours, comparison with the neighborhood average
  (without revealing other venues' data).
- **Menu photo → deal in one step:** the AI recognizes the menu, the owner picks a dish and sets a discount.

---

## Stage 4. How the service could make money (hypotheses to test in the pilot)

- **Pro for venues:** promotion in the results labeled "Ad" (ranking stays honest, ads are separate),
  extended analytics, unlimited menu recognition.
- **A small commission on surprise-box reservations.**
- **B2B with university canteens:** canteen menus and deals in one place, demand statistics.

Do not invent prices in advance: ask 3–5 venues in the pilot how much they would pay and for what.

---

## Technical debt (to do along the way)

| What | Why |
|---|---|
| Alembic instead of `CREATE IF NOT EXISTS` + `ALTER` | A schema change cannot be rolled back today, which is dangerous on a server with user data |
| Split `static/index.html` (~1800 lines) into JS modules | One file is hard to review and change as a team of two |
| Log out on all devices, password change and reset | The mechanism already exists (`users.tokens_valid_after`); endpoints and a screen are needed |
| Error logging with alerts (Sentry free tier or similar) | During the pilot, errors must reach the team instead of getting lost in `docker logs` |
| Map tiles without an external service | Without internet in the browser the map does not load (the map library itself is bundled in `static/vendor/`) |
| Translate the dashboard and dialogs into Kazakh and English | They are Russian only for now |

---

## What goes into the thesis

1. **ML ranking with offline metrics** (stage 1): covers the "AI/ML" requirement with more than a chatbot.
2. **PostGIS vs Redis benchmark** (`/admin/benchmark`): already done; it needs a table and a chart in the text.
3. **Security model:** roles and RBAC, demo mode, protection against logging in through the public link, token revocation,
   rate limits. This answers "what if it goes on the internet".
4. **Pilot metrics** (stage 2), even with a small sample: they show the service was tested on real people.
