# Tiimdi mobile app (Expo / React Native)

The native Tiimdi app for Android and iOS. It talks to the same REST API as the web app (`app/main.py`);
the backend does not change. Screens, texts (ru / kk / en) and design follow `static/index.html` (v0.26: neutral colours with
one accent colour, system fonts, a calm map).

| Tab | What it does |
|---|---|
| Map | MapLibre map (OpenFreeMap `liberty` without shop and transport icons, dark: a darkened `positron`), your location, one plain dot per venue (no names or prices); a tap shows a small card (venue, best deal, price, discount, distance) that opens the venue; search filters the dots. The map is flat; 3D houses appear only when zoomed in close on capable phones |
| Nearby | Deal cards sorted by value (or "picked for you"), advice from `/recommend`, "Price is right" upvote |
| Saved | Saved deals: on the device, and in `/favorites` when signed in |
| Settings | Glasses button for low-vision mode, profile (sign in / sign up / delete account), language and theme pickers, Telegram / WhatsApp support (shown when set on the server), about, privacy policy, terms |

A venue screen (Deals / Menu / Reviews / Contacts, review form, "Report") opens from a pin or a card. The assistant
chat (`POST /ai/ask`) opens from the round sparkle button on the map.

Stack: Expo SDK 58, expo-router, TypeScript, `@maplibre/maplibre-react-native` (native map),
`maplibre-gl` (web preview only), expo-location, expo-secure-store (JWT), AsyncStorage (settings, saved deals).
Everything is free and open source.

## Requirements

- Node.js 20 or newer (`node -v`)
- The Tiimdi API running somewhere: on your computer `docker compose up -d` in the repository root starts it on port 8000
- For a phone: Android or iPhone on the **same Wi-Fi** as the computer

## Run it

```bash
cd mobile
npm install
npx expo start
```

The terminal shows a QR code and a menu:

- `w`: open in the browser (web preview, the quickest way to look at the screens on the computer)
- `a`: Android emulator (needs Android Studio)
- a phone: see below

Type check: `npm run typecheck` (`tsc --noEmit`).

### Which API address the app uses

1. `EXPO_PUBLIC_API_URL`, if set (in `mobile/.env.local` or in the shell)
2. otherwise, on a phone: the computer that runs `npx expo start`, port 8000 (`http://<PC LAN IP>:8000`)
3. otherwise (web preview): `http://localhost:8000`

To set it explicitly, copy `.env.example` to `.env.local` and uncomment the line:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.10:8000
```

Find your computer's LAN address with `ipconfig` (Windows, "IPv4 Address" of the Wi-Fi adapter) or `ipconfig getifaddr en0` (macOS).
Restart `npx expo start` after changing it. `.env.local` is not committed.

**CORS.** `CORS_ORIGINS` in the server's `.env` matters only for the web preview (`npx expo start --web` runs on
`http://localhost:8081`, so add that origin). The native app on a phone is not a browser, so CORS does not apply to it.

**Windows firewall.** The first time the phone calls `http://<PC LAN IP>:8000`, Windows may ask whether Docker may accept
connections on private networks: allow it.

## Testing on a phone

### Expo Go (quick, no build)

Install **Expo Go** from Google Play or the App Store and scan the QR code from `npx expo start`.
Every screen works except the map: Expo Go does not contain the MapLibre native module, so the Map tab shows a short note
instead. Use a development build to see the map.

### Development build (everything, including the map)

A development build is your own copy of Expo Go with the native modules of this app. EAS builds it in the cloud for free
(the free plan has a monthly build quota and a queue).

```bash
npm install -g eas-cli
eas login                     # free Expo account
eas init                      # creates the project on expo.dev and prints its id
```

`eas init` cannot edit `app.config.ts` itself, so it prints the project id: open `app.config.ts` and paste it into
`const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID ?? '<id>'`. The id is not a secret and can be committed.

```bash
eas build --profile development --platform android
```

Open the link EAS prints on the phone and install the `.apk`. Then `npx expo start` on the computer and open the project
from the development build (it finds the computer on the same Wi-Fi, or scan the QR code).

For iOS: `eas build --profile development --platform ios`. **No Mac is needed**: EAS builds on its own Macs. You need an
Apple Developer account ($99 per year) and must register the iPhone once: `eas device:create`.

### Build profiles (`eas.json`)

| Profile | For | API address | Plain HTTP |
|---|---|---|---|
| `development` | everyday work with `npx expo start` | your computer (see above) | allowed |
| `preview` | an installable test `.apk` / iOS build without the computer | `EXPO_PUBLIC_API_URL` in `eas.json`: put your PC LAN IP there | allowed |
| `production` | the stores | `EXPO_PUBLIC_API_URL` in `eas.json`: your HTTPS domain | blocked (HTTPS only) |

## Publishing to the stores

See [docs/STORES.md](../docs/STORES.md) for the store checklist (privacy, account deletion, moderation). In short:

1. Host the API on your own HTTPS domain and set `EXPO_PUBLIC_API_URL` of the `production` profile in `eas.json`.
2. Android: `eas build --profile production --platform android` gives an `.aab`; upload it to Google Play Console
   (or `eas submit --platform android`). Package name: `app.tiimdi`.
3. iOS: `eas build --profile production --platform ios`, then `eas submit --platform ios` uploads it to App Store Connect.
   Bundle id: `app.tiimdi`. Again, no Mac is needed.

Version: `version` in `app.config.ts` is the version people see; build numbers are increased by EAS automatically
(`appVersionSource: remote`, `autoIncrement`).

## Project layout

```
mobile/
  app/                    screens (expo-router: one file = one route)
    (tabs)/               Map (index), Nearby, Saved, Settings
    venue/[id].tsx        venue screen
    assistant.tsx         assistant chat
    profile.tsx auth.tsx about.tsx
  src/
    api/                  API client (base URL, X-Device-Id, JWT) and response types
    state/                settings, account, saved deals, deals and filters, toast
    components/           UI kit, deal card, filter sheet, picker, tab bar (icons only), icons
    components/map/       DealMap.tsx (native MapLibre), DealMap.web.tsx (MapLibre GL JS), pin layers, pin card, styles
    i18n/strings.ts       ru / kk / en
    lib/                  formatting, fuzzy search, events, storage, support links, device check for 3D
    theme/colors.ts       palette; ACCENT is the one accent colour (change it to recolour the app)
  app.config.ts           app name, ids, permissions, plugins
  eas.json                EAS build profiles
```

Notes:

- The device id sent as `X-Device-Id` (price confirmations, reviews, events) is a random UUID created on first start and stored
  on the device. The JWT is kept in the secure store (Keychain / Keystore).
- Location is asked once, on the first start, and only "while using the app". Without it the app uses the centre of Almaty;
  a tap on the map moves the search point.
- Map data © OpenStreetMap contributors, tiles and styles by OpenFreeMap (free, no key).
