import { openPage } from '@/lib/pages';
import { useSettings } from '@/state/settings';

import { Txt } from './ui';

/** "By continuing you accept the {terms} and the {privacy}" with tappable links to the server pages. */
export function TermsText({ template, size = 12, center }: { template: 'agree' | 'agree_cb'; size?: number; center?: boolean }) {
  const { c, t } = useSettings();
  const parts = t(template).split(/(\{terms\}|\{privacy\})/);
  return (
    <Txt w="sb" size={size} color={c.mut} lh={1.45} style={center ? { textAlign: 'center' } : undefined}>
      {parts.map((p, i) =>
        p === '{terms}' || p === '{privacy}' ? (
          <Txt
            key={i}
            w="xb"
            size={size}
            color={c.pri}
            accessibilityRole="link"
            onPress={() => openPage(p === '{terms}' ? '/terms' : '/privacy')}
            style={{ textDecorationLine: 'underline' }}
          >
            {t(p === '{terms}' ? 'terms_gen' : 'privacy_gen')}
          </Txt>
        ) : (
          p
        ),
      )}
    </Txt>
  );
}
