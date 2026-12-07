# Publishing Tiimdi to the App Store and Google Play

Tiimdi has two clients on the same API: the web app (`static/`) and the native mobile app in [`mobile/`](../mobile/README.md)
(Expo / React Native, one code base for Android and iOS). The store packages are built from `mobile/` with EAS Build,
free and in the cloud, so no Mac is needed for iOS. The server side already has everything a store review asks for.
This page is the checklist.

## What is already in the app (v0.26)

| Store requirement | Where it is |
|---|---|
| In-app account deletion (Apple 5.1.1(v), Google Play account deletion policy) | Settings → Profile → Delete account (web and mobile app); `DELETE /auth/me` with the password. Removes the account, favorites, upvotes, reviews, support tickets, venue requests and account-linked events |
| Web link to request deletion (Google Play) | `https://<your-domain>/privacy#delete` (same steps work in any browser; fallback through the support form in the mobile app or the Telegram / WhatsApp contact) |
| Privacy policy URL | `https://<your-domain>/privacy` (ru + en) |
| Terms / EULA with zero tolerance for objectionable content (Apple 1.2) | `https://<your-domain>/terms`; a checkbox on registration and a note next to the review form (both open the page from the app) |
| UGC: filter, report, block, act within 24 h (Apple 1.2, Google Play UGC policy) | Profanity filter on reviews; "Report" on every review hides that author for the reporter at once; moderators see reports in the queue and can block the author (`POST /mod/reviews/{id}/block-author`), which hides all their reviews and locks their account |
| Contact for users | Settings → Write in Telegram / Write in WhatsApp (web and mobile app); set `SUPPORT_TELEGRAM` (username) and `SUPPORT_WHATSAPP` (phone in international format) in `.env`. The rows stay hidden until set. The mobile app also has a support form (`POST /support`, a ticket in the moderator queue) |
| No hidden features (Apple 2.3.1) | No secret gestures or hidden logins; staff dashboards appear only for staff roles |
| Login | Own login and password only, so "Sign in with Apple" (Apple 4.8) is not required |
| Security | Security headers (CSP, HSTS over HTTPS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy), bcrypt, JWT with revocation, rate limits, IPs stored only as salted hashes, event coordinates rounded to ~100 m, events kept 12 months |
| Native app | `mobile/`: native map (MapLibre), location "while using the app" only, JWT in the Keychain / Keystore, ru / kk / en, dark theme, low-vision mode, VoiceOver / TalkBack labels |
| Installable web app (optional) | `manifest.webmanifest`, service worker (`/sw.js`), regular and maskable icons, `apple-touch-icon` |
| Android app link verification (only for a Trusted Web Activity build) | `/.well-known/assetlinks.json`, served when `ANDROID_PACKAGE` and `ANDROID_CERT_SHA256` are set. Not needed for the Expo app |

## Before you submit (things only the operator can do)

1. **Host it over HTTPS** on your own domain (see "Before deploying to a server" in the README). Stores will not accept
   an `http://` or `trycloudflare.com` address. Personal data of Kazakhstan residents must be stored on servers in Kazakhstan.
2. **Fill in the operator.** `static/privacy.html` and `static/terms.html` say "the operator of Tiimdi": add the legal name
   (individual entrepreneur or company) and a contact e-mail. Both stores ask for a support URL and e-mail too.
3. **`.env`:** `DEMO_ACCOUNTS=0`, your own `ADMIN_USERNAME` / `ADMIN_PASSWORD`, `CORS_ORIGINS=https://<your-domain>`, `TRUST_PROXY=1` behind the proxy.
4. **Real data.** Reviewers reject empty apps: load real venues and deals for at least one area.
5. **Moderators.** Someone must actually read the report queue every day (the terms promise 24 hours).
6. **Review account.** Create a normal user account for the store reviewers and put its login in the review notes.
7. **Point the app at the server:** set `EXPO_PUBLIC_API_URL` of the `production` profile in `mobile/eas.json` to `https://<your-domain>`.
   Production builds refuse plain `http://`.
8. When you change any file in `static/`, bump `VERSION` in `static/sw.js` so installed copies update.

## Google Play (Android)

Cost: a one-time $25 developer registration. New personal developer accounts must run a closed test with at least 12 testers
for 14 days before the first production release.

1. Build with EAS (see [mobile/README.md](../mobile/README.md) for `eas login` and `eas init`):
   ```bash
   cd mobile
   eas build --profile production --platform android
   ```
   EAS creates and keeps the upload key and gives an `.aab`. Package name: `app.tiimdi`.
2. Create the app in Play Console and upload the `.aab` (or `eas submit --platform android` after the first manual upload).
   Keep Play App Signing on.
3. Run the closed test with the `.aab` from step 1; `preview` builds (`.apk`) are handy for your own phone before that.
4. Store listing: privacy policy `https://<your-domain>/privacy`, account deletion URL `https://<your-domain>/privacy#delete`.
5. **Data safety** answers for the current build:
   - Collected: approximate location (the search point, rounded to about 100 m, saved with usage events), username, optional display name
     and optional e-mail (account), user content (reviews; support messages sent from the mobile app's form), app interactions (impressions, clicks,
     saves, upvotes). The profile photo (web), the guest profile and settings stay on the device.
   - Device or other IDs: a random install id (`X-Device-Id`) used to count price confirmations and reviews once per device and for ranking events.
   - Not shared with third parties for advertising; no ads; data encrypted in transit (HTTPS); users can request deletion.
6. Content rating questionnaire: user-generated content with moderation, no purchases, no gambling.

## App Store (iOS)

Cost: Apple Developer Program, $99 per year. **No Mac is needed:** EAS builds and signs the app on its own Macs.

1. Build and upload:
   ```bash
   cd mobile
   eas build --profile production --platform ios     # asks for your Apple ID once and creates the certificates
   eas submit --platform ios                         # uploads the build to App Store Connect / TestFlight
   ```
   Bundle id: `app.tiimdi`. Test on your iPhone through TestFlight before sending it to review.
2. The location text in the permission dialog (`NSLocationWhenInUseUsageDescription`) is already in `app.config.ts`
   and `mobile/locales/*.json` (ru / kk / en). Location is used only while the app is open; there is no background location.
3. App Store Connect: privacy policy URL, support URL, the review account, age rating with user-generated content.
4. **App Privacy** answers match the Google Play list above; "Data used to track you": none.

**Review risk.** Apple guideline 4.2 (minimum functionality) asks that an app offers more than a website. The Expo app is a native
app with its own screens, native map, location, secure token storage and offline settings. Extras that help further: push
notifications for saved deals and a home-screen widget. Approval is never guaranteed in advance.

## Quick self-check

```bash
docker compose exec api python -m unittest discover -s tests
curl -sI https://<your-domain>/ | grep -i -E "content-security-policy|strict-transport|x-frame"
curl -s https://<your-domain>/manifest.webmanifest
curl -s https://<your-domain>/.well-known/assetlinks.json
```
