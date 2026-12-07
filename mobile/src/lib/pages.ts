import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';

import { pageUrl } from '@/api/client';

/** Opens a server page (privacy policy, terms) in the in-app browser. */
export const openPage = (path: string) =>
  WebBrowser.openBrowserAsync(pageUrl(path)).catch(() => Linking.openURL(pageUrl(path)));
