# Tiimdi.app (v0.26)

[![tests](https://github.com/bew2k/Tiimdi.app-/actions/workflows/tests.yml/badge.svg)](https://github.com/bew2k/Tiimdi.app-/actions/workflows/tests.yml)

Geo-aggregator of food deals in Almaty: shows nearby venue promotions on a map, ranks them by "value"
with a formula and a Learning-to-Rank ML model on top of it, and lets venues add their own deals (cold-start solution).
Portfolio project, showcase version.

**Stack:** Python 3.12 · FastAPI · asyncpg (raw SQL) · PostgreSQL 16 + PostGIS · Redis 7 · NumPy (ML) · PyJWT + bcrypt · Docker Compose · GitHub Actions · Postman · MapLibre GL (vector map, OpenFreeMap tiles, 3D buildings only up close)

**Highlights**
- PostGIS radius search (`ST_DWithin` on a GiST index), ranking formula `0.35·discount + 0.25·cheapness + 0.25·proximity + 0.15·upvotes`
- Learning-to-Rank (v0.24): logistic regression trained with IRLS on impressions and clicks, position-bias correction, personalization by favorite category, champion/challenger against the formula, explanations on the deal card (see [ML ranking](#ml-ranking-learning-to-rank))
- v0.26: simpler interface: neutral palette with one accent colour and system fonts, unlabeled map pins with a small card on tap, a calm grey map that stays flat and turns 3D only when zoomed in close on capable phones, icon-only tab bar, rebuilt Settings (language and theme pickers, low-vision glasses button), support through Telegram and WhatsApp instead of an in-app form
- v0.25: store readiness: in-app account deletion, privacy policy and terms, report and block for reviews, security headers, installable PWA, Android app links (see [Mobile stores](#mobile-stores-v025))
- JWT auth (bcrypt) and role-based access control: `user`, `business`, `mod`, `admin`; business / moderator / admin dashboards with a moderation workflow
- Secure-by-default setup: demo accounts off, per-install JWT secret, token revocation, demo staff accounts blocked on the public tunnel (see [Accounts and security](#accounts-and-security-v023))
- Redis: versioned response cache, rate limits, one upvote per client per day
- AI layer behind a provider interface (mock / OpenAI-compatible), circuit breaker, daily quota, fallback provider, Pydantic validation of model output; the AI never chooses deals, it only explains the ranked result, reads menu photos and answers chat questions from real data
- Deal formats `regular`, `surprise_box`, `happy_hour`; dish search across venue menus; "combo for my budget" builder
- Interaction events (impressions with context, clicks, saves, upvotes) logged and used to train the ranking model; PostGIS vs Redis benchmark, including a scale run up to 1M points
- Single-file frontend: fuzzy search (typos, synonyms, wrong keyboard layout), ru / kk / en, low-vision mode, reviews, saved deals
- 87 unit and API tests, no network or keys needed; GitHub Actions builds the image, runs them and smoke-tests the full stack on every push

## Screenshots

<p>
  <img src="docs/screenshots/map.png" width="24%" alt="Map with deals">
  <img src="docs/screenshots/pin-card.png" width="24%" alt="Deal card after tapping a pin">
  <img src="docs/screenshots/venue.png" width="24%" alt="Venue page">
  <img src="docs/screenshots/map-3d.png" width="24%" alt="3D map up close">
</p>
<p>
  <img src="docs/screenshots/dark-theme.png" width="24%" alt="Dark theme">
  <img src="docs/screenshots/feed.png" width="24%" alt="Nearby deals">
  <img src="docs/screenshots/profile-tab.png" width="24%" alt="Settings">
  <img src="docs/screenshots/filters.png" width="24%" alt="Filters">
</p>

Screenshots use made-up venues and prices.

API documentation (Swagger):

![API docs](docs/screenshots/api-docs.png)

**Showcase version:** the real venue dataset, photos and one-click launchers are intentionally not included, so the repo is for reading, not a turnkey demo. `data/*.csv` contain only header rows: fill them with your own data (see `data/README.txt`).

**Authors:** Bek Kadyrbekov ([@Bew2k](https://github.com/Bew2k)) and Zholdas Bekassyl ([@bekassyl08](https://github.com/bekassyl08)).
**License:** [PolyForm Noncommercial 1.0.0](LICENSE). Viewing and noncommercial use are allowed; commercial use requires the authors' written permission.
The bundled MapLibre GL JS (`static/vendor/maplibre/`) is under its own BSD-3-Clause license, see `static/vendor/maplibre/LICENSE.txt`.

## Run

```bash
docker compose up --build
```

- App: http://localhost:8000 · Swagger: http://localhost:8000/docs. The map needs internet access in the browser (OpenFreeMap tiles).
- On first start the tables are created and seeded from `data/*.csv`. With the header-only files the map is empty until you add venues
  (via CSV, or through the API with a `business` / `admin` account).
- Reset the database: `docker compose down -v && docker compose up --build`.
- PostgreSQL and Redis ports are not published; the API reaches them over the internal Docker network.
  Look into the DB: `docker compose exec db psql -U tiimdi -d tiimdi`.
- Real AI instead of the mock: `cp .env.example .env`, uncomment one provider block, then `docker compose up -d`.

Without Docker you need PostgreSQL with PostGIS and Redis, then:
```bash
cp .env.example .env   # adjust DATABASE_URL / REDIS_URL
pip install -r requirements.txt
export $(grep -v '^#' .env | xargs) && uvicorn app.main:app --reload
```

## Accounts and security (v0.23)

- **Roles.** Registration creates a `user`. The `business` role is granted by a moderator after a venue application
  (`POST /business-requests`); `mod` and `admin` are assigned by an admin, and an admin cannot change their own role.
  A business account can add deals and menus only for its own venue, and its deals go to moderation first.
  Unpublished deals are visible only to their author, the venue owner and staff. `/menu/extract` (spends AI quota) needs business/mod/admin.
- **Demo-account mode (`DEMO_ACCOUNTS`).** Off by default, both in the code and in `docker-compose.yml`. With `DEMO_ACCOUNTS=1` in `.env`
  (local machine only) the login dialog shows quick-login buttons for `student`, `business`, `moderator` and `admin`;
  their public passwords live in one place, `app/auth.py`. With `DEMO_ACCOUNTS=0` any account that still has its demo password
  is locked and its existing tokens stop working.
- **Tunnel guard.** The optional phone link (`docker compose --profile phone up -d`, a free `trycloudflare.com` address)
  never lets the demo moderator or demo admin in: requests that arrive through Cloudflare carry `CF-Connecting-IP` / `CF-Ray`
  headers, which Cloudflare sets itself, so login and API calls with those accounts are refused there. Demo student and business still work.
- **JWT secret per install.** If `JWT_SECRET` is not set, a random secret is generated on first start and stored in the DB
  (table `app_secrets`), so every installation signs tokens with its own key. The old hard-coded default from earlier versions is ignored.
  After upgrading to v0.23 everyone has to log in once more.
- **Token revocation.** `users.tokens_valid_after` invalidates tokens issued before an account was locked or taken over.
- **Real administrator.** Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` (at least 10 characters) in `.env`; the account is created on startup.
  If the login belongs to a locked demo account it is taken over with the new password; an existing account of a stranger is never promoted.
- **Network defaults.** `TRUST_PROXY=0` (X-Forwarded-For is ignored unless you run behind a proxy) and CORS allows only
  `http://localhost:8000` by default.

## Mobile stores (v0.25)

- **Account deletion.** Settings → Profile → Delete account (password required), `DELETE /auth/me`. Removes the account and everything
  linked to it: reviews, favorites, upvotes, support tickets, venue requests, usage events. The last administrator and demo accounts cannot be deleted.
- **User content.** Reviews pass a profanity filter; "Report" hides the author for the reporter at once and puts the review in the moderator queue;
  a moderator can block the author (`POST /mod/reviews/{id}/block-author`): all their reviews are hidden, new ones are refused and their account is locked.
- **Legal pages.** `/privacy` and `/terms` (Russian and English); the terms are accepted on registration and shown next to the review form.
- **Security headers.** Content-Security-Policy, HSTS over HTTPS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy on every page except `/docs`.
- **Less personal data.** Client IPs are stored only as salted hashes, event coordinates are rounded to about 100 m, events are kept 12 months.
- **Installable.** `manifest.webmanifest`, service worker, maskable icons; `/.well-known/assetlinks.json` for an Android TWA when `ANDROID_PACKAGE` and `ANDROID_CERT_SHA256` are set.
- **No hidden features.** The old secret logo login is gone; staff dashboards appear only for staff roles.

How to build the Google Play and App Store packages, and what only the operator can do (domain, legal name, moderators): [`docs/STORES.md`](docs/STORES.md).

## Mobile app

A native Android and iOS app lives in [`mobile/`](mobile/README.md): Expo (React Native, TypeScript), the same REST API, native MapLibre map,
ru / kk / en, dark theme and low-vision mode. Run it with `cd mobile && npm install && npx expo start`; store builds are made in the cloud
with EAS, so iOS needs no Mac. Details: [`mobile/README.md`](mobile/README.md).

## API endpoints

| Method | URL | Description |
|---|---|---|
| GET | `/deals/nearby?lat&lon&radius&category&max_price&deal_type&budget&sort&limit` | Deals within a radius (PostGIS `ST_DWithin`); sort = best / ml / price / distance / discount; the `ranker` field is `formula` or `ml` |
| GET | `/ml/model` | Active ML model: algorithm, features, weights, "formula vs model" metrics |
| POST | `/admin/ml/train?sessions&seed&include_real` | Retrain the model (admin only); it goes live only if its NDCG@5 is not worse than the formula's |
| GET | `/deals/trending?lat&lon` | "Trending nearby": top deals by value score |
| GET | `/recommend?lat&lon&budget&ai=true` | "What to get for my budget" advice: rule-based, or an AI explanation with `ai=true` (`advice_source` = `ai` or `rules`) |
| GET | `/deals/{id}` · `/venues/nearby` | Deal details (unpublished ones only for author, owner and staff) · venues within a radius |
| GET | `/menu/search?q&lat&lon` | Dish search in the menus of nearby venues |
| POST | `/auth/register` · `/auth/login` · GET `/auth/me` | Registration, login (JWT, bcrypt), profile and points |
| DELETE | `/auth/me` | Delete your account and its data (password required; 5 per 10 min) |
| GET | `/auth/demo-accounts` | Quick-login buttons (only with `DEMO_ACCOUNTS=1`) |
| POST | `/venues` | Register a venue (business / mod / admin) |
| POST | `/deals` | Add a deal (business: own venue only, goes to moderation; 10/min limit) |
| POST | `/deals/{id}/upvote` | Confirm a price (once per account; without login once per day per client) |
| POST | `/menu/extract` | Menu photo to item list (business / mod / admin; stores nothing; 5 requests/min, up to 5 MB) |
| POST/GET | `/venues/{id}/menu` | Save (owner / mod / admin) / get a venue menu |
| GET/POST | `/venues/{id}/reviews` · POST `/reviews/{id}/report` | Venue reviews (rating 1-5, 5/min limit, profanity filter) · report a review |
| POST | `/business-requests` | Venue verification request (3/hour limit) |
| GET/POST/DELETE | `/favorites` · `/favorites/{id}` | Saved deals on the server |
| POST | `/ai/ask` · GET `/combo/suggest` | AI chat over real data · combo for a budget |
| POST | `/support` | Support ticket |
| POST | `/events` | Interaction events for learning-to-rank |
| POST | `/mod/reviews/{id}/block-author` | Block a review author: hide all their reviews, refuse new ones, lock the account (mod / admin) |
| GET | `/privacy` · `/terms` · `/manifest.webmanifest` · `/sw.js` · `/.well-known/assetlinks.json` | Legal pages, PWA files, Android app links |
| — | `/business/*` · `/mod/*` · `/admin/*` | Business analytics · moderation (applications, deals, reviews, tickets) · roles, overview, CTR, benchmark |
| GET | `/health` · `/ai/status` | API, Redis, AI and demo-mode status |

Interactive docs: `/docs` (Swagger UI).

## Request flow: search and recommendation

1. Client calls `GET /deals/nearby (lat, lon, radius)`
2. API checks Redis; on a hit the cached response is returned (`"cached": true`)
3. On a miss, PostGIS runs `ST_DWithin` on a GiST index (R-tree) plus `ST_Distance` in meters
4. The API ranks results: `score = 0.35·discount + 0.25·cheapness + 0.25·proximity + 0.15·upvotes` (`app/ranking.py`)
5. With `sort=ml` the candidates are re-ordered by the ML model (`app/ml.py`), taking into account the user's budget, the time of day and favorite categories
6. Any write (`POST`) invalidates the cache (the key version in Redis is incremented)

## ML ranking (Learning-to-Rank)

- **Model:** logistic regression of clicks, trained with Newton's method (IRLS) and L2, plain NumPy without heavy libraries.
  11 features: discount, cheapness, within budget, proximity, popularity, rating, open now, the user's favorite category,
  surprise box, happy hour, lunch time.
- **Position-bias correction:** during training the display position (1–5+) enters the model as separate features; at serving
  time every deal is scored as if it were at position 1, so the model does not learn that "the top gets more clicks".
- **Data:** real events from `interaction_events` (an impression with context; a click/save/upvote within 30 minutes) plus
  simulated student sessions (position-based click model) while there are few real users.
- **Champion/challenger:** a new model goes live only if its NDCG@5 on held-out sessions is not lower than the formula's.
  Without a model, `sort=ml` returns the formula ranking.
- **Explainability:** the API returns `score_parts` (points per formula criterion) and, with `sort=ml`, `ml_why`
  (the largest feature contributions); the app only marks the order as "picked for you" and keeps the numbers out of the user's way.
- **Experiment:** `docker compose exec api python scripts/ml_experiment.py` (5 seeds, learning curve, catalog size).
  Results and analysis: [`docs/ML.md`](docs/ML.md). On the authors' catalog of 12 real deals the model gives +6.3% NDCG@5 over the formula.
- **Showcase note:** with the header-only CSVs there is no catalog to train on, so the app starts with the formula; add deals and
  call `POST /admin/ml/train`.

## AI and what happens when it is unavailable

The AI does **not** choose deals: selection and sorting are done by the formula in `app/ranking.py`. The AI only explains the ready top-3 (`/recommend?ai=true`), reads menu photos (`/menu/extract`) and phrases chat answers (`/ai/ask`) from deals and menus that PostGIS already found; without an AI provider the chat answers with a built-in rule-based assistant. Model output is treated as untrusted: it is validated against a schema (Pydantic), junk items are dropped, and deal titles are marked as data, not instructions, in the prompt.

Configuration: `AI_PROVIDER=mock` (default, no keys needed) or `openai_compat` (Gemini, OpenRouter, Groq, Ollama, ...). See `.env.example`. Connectivity check: `docker compose exec api python -m app.ai [photo.jpg]`.

| Situation | System behavior |
|---|---|
| Out of tokens / rate limit (HTTP 429) | Provider is disabled for the `Retry-After` time (5 min by default); the fallback provider is used if configured, otherwise rule-based advice |
| No answer within `AI_TEXT_TIMEOUT` (8 s) or no connection | Same; disabled for 2 min so following requests do not wait for the timeout |
| Invalid key (401/403) / server error (5xx) | Disabled for 15 min / 1 min; `/ai/status` shows the reason |
| Own `AI_DAILY_LIMIT` ceiling reached | AI is not called until the next day (UTC); the counter lives in Redis |
| Repeated request with the same input | Answered from Redis (advice 10 min, menu 24 h), no tokens spent |
| Redis unavailable | Cache and limits are disabled for 10 s, the API keeps working; the daily limit is counted in process memory |
| AI fully unavailable | `/recommend` returns rule-based advice (`advice_source: "rules"`); menu extraction returns a clear error and manual entry stays possible |

## Tests

```bash
docker compose exec api python -m unittest discover -s tests -v
```
85 tests, no network or keys needed: `test_ranking.py` (formula), `test_ml.py` (features, IRLS, position correction,
NDCG/AUC metrics, simulator, serving), `test_guard.py` (circuit breaker, daily quota),
`test_ai.py` (all AI failure scenarios, chat query parsing), `test_profanity.py` (review filter), `test_api.py`
(JWT, roles, moderation, demo mode, tunnel guard, token revocation, `ml` sorting, admin-only training,
account deletion, author blocking, security headers, legal and PWA files;
the DB and Redis are replaced with in-memory fakes).
GitHub Actions (`.github/workflows/tests.yml`) builds the image, runs the tests and starts the full stack on every push.

Postman: import `postman/tiimdi.postman_collection.json`, then Collection Runner → Run (`base_url` = `http://localhost:8000`).
Request #0 logs in as the demo admin and saves the token for the rest, so it needs `DEMO_ACCOUNTS=1` (or put your own admin into it);
request #19 with a photo is run manually.

Performance: `docker compose exec api python scripts/benchmark.py` (or `GET /admin/benchmark` as admin) compares PostGIS + ranking with Redis cache hits and checks that the GiST index is used.
Scale run: `docker compose exec api python scripts/benchmark.py --scale` (1k to 1M random points in a separate table, GiST vs a full scan vs Redis).

## Interface

- Tabs: Map, Nearby (cards), Saved (finished deals turn grey and disappear after 3 days), Settings (gear: profile, language, theme, low-vision mode, support, privacy and terms); Dashboard appears only for business / moderator / admin.
  The tab bar shows icons only.
- The map screen keeps only search, the filter button and two round buttons; categories, deal type, radius, budget and sorting are in the filter panel.
  Pins carry no names or prices: tapping a pin opens a small card, tapping the card opens the venue. Searching narrows the pins. The list of deals lives in the Nearby tab.
- Venue page with tabs: Deals, Menu, Reviews, Contacts; reviews can be left by users.
- Search with autocorrection: typos, synonyms, wrong keyboard layout.
- Assistant (the sparkle button on the map) with deal, dish and combo suggestions.
- Settings: language (Russian, Kazakh, English) and light/dark/auto theme open short pickers; the glasses button at the top turns on the low-vision mode (larger text and higher contrast); animations follow the system "reduce motion" setting.
- Support: "Write in Telegram" and "Write in WhatsApp" rows appear in Settings when `SUPPORT_TELEGRAM` / `SUPPORT_WHATSAPP` are set (`GET /app-config`); there is no in-app support form.
- Map: a calm grey style without shop and transport icons; it stays flat, and 3D buildings appear only from zoom 17.5 on phones with enough memory and cores. Old phones keep the flat map. Bounded to Almaty and its surroundings.
- Product decisions and roles: `docs/PRODUCT.md`.

## Structure

```
app/        main.py (API) · auth.py (JWT, RBAC, demo accounts) · ai.py (AI providers, chat) · guard.py (circuit breaker, daily quota)
            cache.py (Redis) · db.py (PostGIS, CSV seeding) · ranking.py (formula) · ml.py (Learning-to-Rank) · config.py · schema.sql
mobile/     the Expo app for Android and iOS (see mobile/README.md)
static/     index.html (the whole frontend in one file) · privacy.html, terms.html · manifest.webmanifest, sw.js, icons/ · vendor/maplibre
data/       venues.csv, deals.csv, menu.csv (headers only)
scripts/    benchmark.py (PostGIS vs Redis, --scale) · ml_experiment.py (ML experiment)
tests/      unittest      postman/   request collection      docs/   PRODUCT.md, ML.md, ROADMAP.md, STORES.md
.github/    workflows/tests.yml (CI)
```

## Known limitations

- Most of the UI is in three languages; the dashboards and some dialogs are Russian only.
- Venue photos: the `venues.photo_url` column exists, uploading is not implemented yet (a colored cover with an icon is shown without a photo).
- Guests (not logged in) can still upvote and leave reviews: repeats are limited per device/IP, which stops accidents, not deliberate abuse.
- The DB schema uses `CREATE IF NOT EXISTS` and `ALTER ... ADD COLUMN IF NOT EXISTS`, no migrations (Alembic) yet.
- If Redis is unavailable, rate limits and the guest "1 upvote per day" rule do not apply.
- Port 8000 is published on all network interfaces, so the app is reachable from the local network: do not run it with `DEMO_ACCOUNTS=1` on untrusted Wi-Fi.
- Local Ollama on CPU is slow: set `AI_TIMEOUT=180` and `AI_TEXT_TIMEOUT=30`.

## Before deploying to a server

- `.env`: keep `DEMO_ACCOUNTS=0`, set your own `ADMIN_USERNAME` / `ADMIN_PASSWORD`, optionally your own `JWT_SECRET` (32+ characters).
- `CORS_ORIGINS` = your site's address.
- Change the DB password in `docker-compose.yml`, do not publish the DB and Redis ports.
- Put an HTTPS reverse proxy (Caddy / nginx) in front and set `TRUST_PROXY=1` (only behind a proxy).
- AI keys go only into `.env`, never into Git.
- Publishing to Google Play or the App Store: [`docs/STORES.md`](docs/STORES.md).

## Roadmap

A campus pilot with an A/B test of the ML ranking on real users, LightGBM LambdaRank, a Telegram bot, store releases, surprise-box reservations. Details: [`docs/ROADMAP.md`](docs/ROADMAP.md).
