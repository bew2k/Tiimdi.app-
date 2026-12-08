import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/state/auth';
import { DealsProvider } from '@/state/deals';
import { SavedProvider } from '@/state/saved';
import { SettingsProvider, useSettings } from '@/state/settings';
import { ToastProvider } from '@/state/toast';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <AuthProvider>
          <SavedProvider>
            <DealsProvider>
              <ToastProvider>
                <Root />
              </ToastProvider>
            </DealsProvider>
          </SavedProvider>
        </AuthProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const { ready, c, dark } = useSettings();
  const auth = useAuth();
  const done = ready && auth.ready;

  useEffect(() => {
    if (done) SplashScreen.hideAsync().catch(() => {});
  }, [done]);

  if (!done) return null;
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right' }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="venue/[id]" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="assistant" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="profile" />
        <Stack.Screen name="auth" />
        <Stack.Screen name="about" />
      </Stack>
    </>
  );
}
