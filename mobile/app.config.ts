import type { ConfigContext, ExpoConfig } from 'expo/config';

// APP_VARIANT is set per build profile in eas.json: development | preview | production.
// Local `npx expo start` has no variant and behaves like development.
const VARIANT = process.env.APP_VARIANT ?? 'development';
const IS_PROD = VARIANT === 'production';

// The id that `eas init` prints (it is not a secret): paste it between the quotes, or set EAS_PROJECT_ID.
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID ?? '';

const LOCATION_TEXT = 'Tiimdi uses your location to show food deals near you. Location is used only while the app is open.';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Tiimdi',
  slug: 'tiimdi',
  scheme: 'tiimdi',
  version: '0.26.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#f5f6f8',
  // Localized app name and permission text in the system dialogs (iOS)
  locales: {
    ru: './locales/ru.json',
    kk: './locales/kk.json',
    en: './locales/en.json',
  },
  ios: {
    bundleIdentifier: 'app.tiimdi',
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      CFBundleAllowMixedLocalizations: true,
      // Test builds may talk to a local API over plain HTTP (http://<PC LAN IP>:8000). Store builds use HTTPS only.
      ...(IS_PROD ? {} : { NSAppTransportSecurity: { NSAllowsLocalNetworking: true, NSAllowsArbitraryLoads: true } }),
    },
  },
  android: {
    package: 'app.tiimdi',
    adaptiveIcon: {
      backgroundColor: '#2563eb',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    permissions: ['android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION'],
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: './assets/favicon.png',
    bundler: 'metro',
    output: 'single',
    name: 'Tiimdi',
    themeColor: '#f5f6f8',
    backgroundColor: '#f5f6f8',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-font',
    'expo-web-browser',
    'expo-localization',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 96,
        backgroundColor: '#f5f6f8',
        dark: { image: './assets/splash-icon.png', backgroundColor: '#0e1013' },
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: LOCATION_TEXT,
        locationFullAccuracyPermission: false,
        isIosBackgroundLocationEnabled: false,
        isAndroidBackgroundLocationEnabled: false,
      },
    ],
    '@maplibre/maplibre-react-native',
    // Plain HTTP is allowed only in development and preview builds (local API on the LAN)
    ['expo-build-properties', { android: { usesCleartextTraffic: !IS_PROD } }],
  ],
  extra: {
    variant: VARIANT,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
