import { View } from 'react-native';

import { useSettings } from '@/state/settings';

import { Txt } from './ui';

export function Avatar({ name, size = 52, ring }: { name: string; size?: number; ring?: boolean }) {
  const { c } = useSettings();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.brand,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: ring ? 4 : 0,
        borderColor: c.accSoft,
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Txt w="xb" size={Math.round(size * 0.4)} color="#ffffff">
        {(name.trim().charAt(0) || '?').toUpperCase()}
      </Txt>
    </View>
  );
}
