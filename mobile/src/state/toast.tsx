import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui';

type ShowToast = (message: string, ms?: number) => void;
const Ctx = createContext<ShowToast>(() => {});

/** A short message above the tab bar, like the web app's toast. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState('');
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const [still, setStill] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
  }, []);

  const show = useCallback<ShowToast>(
    (message, ms = 2600) => {
      setMsg(message);
      AccessibilityInfo.announceForAccessibility(message);
      if (timer.current) clearTimeout(timer.current);
      Animated.timing(anim, { toValue: 1, duration: still ? 0 : 200, useNativeDriver: true }).start();
      timer.current = setTimeout(() => {
        Animated.timing(anim, { toValue: 0, duration: still ? 0 : 200, useNativeDriver: true }).start();
      }, ms);
    },
    [anim, still],
  );

  return (
    <Ctx.Provider value={show}>
      {children}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.toast,
          {
            bottom: 96 + insets.bottom,
            opacity: anim,
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
          },
        ]}
      >
        <Txt w="b" size={14} color="#ffffff" style={{ textAlign: 'center' }}>
          {msg}
        </Txt>
      </Animated.View>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '88%',
    backgroundColor: '#1e2b27',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 18,
    zIndex: 2500,
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
  },
});
