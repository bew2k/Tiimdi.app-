# Publishing Tiimdi to the App Store and Google Play

Tiimdi is a web app. From v0.25 it ships everything a store build needs on the server side; the store
packages themselves are thin native shells around the same HTTPS site. This page is the checklist.

## What is already in the app (v0.26)

| Store requirement | Where it is |
|---|---|
| In-app account deletion (Apple 5.1.1(v), Google Play account deletion policy) | Settings → Profile → Delete account; `DELETE /auth/me` with the password. Removes the account, favorites, upvotes, reviews, support tickets, venue requests and account-linked events |
| Web link to request deletion (Google Play) | `https://<your-domain>/privacy#delete` (same steps work in any browser; fallback through the Telegram or WhatsApp support contact) |
| Privacy policy URL | `https://<your-domain>/privacy` (ru + en) |
| Terms / EULA with zero tolerance for objectionable content (Apple 1.2) | `https://<your-domain>/terms`; accepted on registration and shown next to the review form |
| UGC: filter, report, block, act within 24 h (Apple 1.2, Google Play UGC policy) | Profanity filter on reviews; "Report" on every review hides that author for the reporter at once; moderators see reports in the queue and can block the author (`POST /mod/reviews/{id}/block-author`), which hides all their reviews and locks their account |
| Contact for users | Settings → Write in Telegram / Write in WhatsApp; set `SUPPORT_TELEGRAM` (username) and `SUPPORT_WHATSAPP` (phone in international format) in `.env`. The rows stay hidden until set |
| No hidden features (Apple 2.3.1) | No secret gestures or hidden logins; staff dashboards appear only for staff roles |
| Login | Own login and password only, so "Sign in with Apple" (Apple 4.8) is not required |
| Security | Security headers (CSP, HSTS over HTTPS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy), bcrypt, JWT with revocation, rate limits, IPs stored only as salted hashes, event coordinates rounded to ~100 m, events kept 12 months |
| Installable app | `manifest.webmanifest`, service worker (`/sw.js`), regular and maskable icons, `apple-touch-icon` |
| Android app link verification | `/.well-known/assetlinks.json`, served when `ANDROID_PACKAGE` and `ANDROID_CERT_SHA256` are set |

## Before you submit (things only the operator can do)

1. **Host it over HTTPS** on your own domain (see "Before deploying to a server" in the README). Stores will not accept
   an `http://` or `trycloudflare.com` address. Personal data of Kazakhstan residents must be stored on servers in Kazakhstan.
2. **Fill in the operator.** `static/privacy.html` and `static/terms.html` say "the operator of Tiimdi": add the legal name
   (individual entrepreneur or company) and a contact e-mail. Both stores ask for a support URL and e-mail too.
3. **`.env`:** `DEMO_ACCOUNTS=0`, your own `ADMIN_USERNAME` / `ADMIN_PASSWORD`, `CORS_ORIGINS=https://<your-domain>`, `TRUST_PROXY=1` behind the proxy.
4. **Real data.** Reviewers reject empty apps: load real venues and deals for at least one area.
5. **Moderators.** Someone must actually read the report queue every day (the terms promise 24 hours).
6. **Review account.** Create a normal user account for the store reviewers and put its login in the review notes.
7. When you change any file in `static/`, bump `VERSION` in `static/sw.js` so installed copies update.

## Google Play (Android)

Cost: a one-time $25 developer registration. New personal developer accounts must run a closed test with at least 12 testers
for 14 days before the first production release.

1. Install Node.js and run Bubblewrap (it downloads the JDK and Android SDK itself):
   ```bash
   npx @bubblewrap/cli init --manifest https://<your-domain>/manifest.webmanifest
   npx @bubblewrap/cli build
   ```
   Choose a package name such as `app.tiimdi.twa`. The free PWABuilder site (pwabuilder.com) produces the same package from the URL.
2. Upload the `.aab` to Play Console, enable Play App Signing, then copy the **SHA-256 of the app signing key**
   (Play Console → Test and release → App integrity).
3. Put both values into `.env` and restart:
   ```
   ANDROID_PACKAGE=app.tiimdi.twa
   ANDROID_CERT_SHA256=AA:BB:...   # comma-separated if you also want the upload key
   ```
   Check `https://<your-domain>/.well-known/assetlinks.json`; without it the app shows a browser address bar.
4. Store listing: privacy policy `https://<your-domain>/privacy`, account deletion URL `https://<your-domain>/privacy#delete`.
5. **Data safety** answers for the current build:
   - Collected: approximate location (the search point, rounded to about 100 m, saved with usage events), username, optional display name
     and optional e-mail (account), user content (reviews), app interactions (impressions, clicks, saves, upvotes).
     The profile photo and the guest profile stay on the device.
   - Not shared with third parties for advertising; no ads; data encrypted in transit (HTTPS); users can request deletion.
6. Content rating questionnaire: user-generated content with moderation, no purchases, no gambling.

## App Store (iOS)

Cost: Apple Developer Program, $99 per year. Building requires a Mac with Xcode.

1. Wrap the site with Capacitor (free):
   ```bash
   npm init -y && npm i @capacitor/core @capacitor/cli @capacitor/ios
   npx cap init Tiimdi app.tiimdi.ios --web-dir static
   npx cap add ios
   ```
   For a first test build, `"server": { "url": "https://<your-domain>" }` in `capacitor.config.json` is enough; then `npx cap open ios`.
   For the store build keep the frontend inside the app (`webDir`) and point its API calls at your server: today `index.html`
   calls the API by relative paths, so this needs a small API-address setting first.
2. In `Info.plist` add `NSLocationWhenInUseUsageDescription`, for example
   "Tiimdi uses your location to show deals near you." Location is used only while the app is open.
3. App Store Connect: privacy policy URL, support URL, the review account, age rating with user-generated content.
4. **App Privacy** answers match the Google Play list above; "Data used to track you": none.

**Review risk.** Apple guideline 4.2 (minimum functionality) asks that an app offers more than its website. Tiimdi brings its own
map, location search, saved deals, accounts and an offline shell, and the iOS build should bundle the frontend in the app rather than
only loading the remote URL. Native extras that help further: push notifications for saved deals and a home-screen widget.
Approval is never guaranteed in advance. The installable web app (Share → Add to Home Screen) works on iPhone without any store.

## Quick self-check

```bash
docker compose exec api python -m unittest discover -s tests
curl -sI https://<your-domain>/ | grep -i -E "content-security-policy|strict-transport|x-frame"
curl -s https://<your-domain>/manifest.webmanifest
curl -s https://<your-domain>/.well-known/assetlinks.json
```
