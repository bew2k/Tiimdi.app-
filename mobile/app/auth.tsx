import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, type TextInputInstance, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { TermsText } from '@/components/TermsText';
import { Btn, Card, Field, Header, Screen, Seg, Txt } from '@/components/ui';
import { errorText, useAuth } from '@/state/auth';
import { useSettings } from '@/state/settings';
import { useToast } from '@/state/toast';

type Mode = 'login' | 'reg';

/** Sign in / sign up. Registration needs the terms checkbox, like the store rules ask. */
export default function AuthScreen() {
  const { c, t, tk } = useSettings();
  const { login, register } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('login');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [email, setEmail] = useState('');
  const [dname, setDname] = useState('');
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const passRef = useRef<TextInputInstance>(null);
  const agreeLabel = t('agree_cb').replace('{terms}', t('terms_gen')).replace('{privacy}', t('privacy_gen'));

  const submit = async () => {
    if (!user.trim() || !pass) return setErr(t('fill_need'));
    if (mode === 'reg' && !agree) return setErr(t('agree_need'));
    setBusy(true);
    const e = mode === 'login' ? await login(user, pass) : await register({ username: user, password: pass, email, display_name: dname });
    setBusy(false);
    if (e) return setErr(errorText(e, tk));
    toast(t('welcome', dname.trim() || user.trim()));
    if (router.canGoBack()) router.back();
    else router.replace('/settings');
  };

  const field = (fn: (v: string) => void) => (v: string) => {
    fn(v);
    setErr('');
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Header title={t(mode === 'login' ? 'a_title_login' : 'a_title_reg')} back />
          <Seg<Mode>
            grow
            value={mode}
            onChange={(m) => {
              setMode(m);
              setErr('');
            }}
            options={[
              { value: 'login', label: t('a_login') },
              { value: 'reg', label: t('a_reg') },
            ]}
          />
          <Card style={{ padding: 16, gap: 12, marginTop: 14 }}>
            <Field
              label={t(mode === 'login' ? 'a_user' : 'a_username')}
              value={user}
              onChangeText={field(setUser)}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              maxLength={mode === 'login' ? 120 : 32}
              returnKeyType="next"
              onSubmitEditing={() => passRef.current?.focus()}
            />
            {mode === 'reg' ? (
              <>
                <Field
                  label={t('a_email')}
                  value={email}
                  onChangeText={field(setEmail)}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  autoComplete="email"
                  maxLength={120}
                  placeholder="you@example.com"
                />
                <Field label={t('a_dname')} value={dname} onChangeText={field(setDname)} maxLength={40} autoComplete="nickname" />
              </>
            ) : null}
            <Field
              ref={passRef}
              label={t('a_pass')}
              value={pass}
              onChangeText={field(setPass)}
              secureTextEntry
              autoCapitalize="none"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              textContentType={mode === 'login' ? 'password' : 'newPassword'}
              maxLength={128}
              returnKeyType="go"
              onSubmitEditing={submit}
            />
            {mode === 'reg' ? (
              <>
                <Txt w="sb" size={12} color={c.mut} lh={1.4}>
                  {t('reg_hint')}
                </Txt>
                {/* the box and the links are siblings: a link inside a checkbox would toggle it or steal the tap */}
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                  <Pressable
                    onPress={() => {
                      setAgree(!agree);
                      setErr('');
                    }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: agree }}
                    accessibilityLabel={agreeLabel}
                    hitSlop={10}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 7,
                      borderWidth: 2,
                      borderColor: agree ? c.pri : c.faint,
                      backgroundColor: agree ? c.pri : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {agree ? <Icon name="check" size={16} color={c.onPri} stroke={3} /> : null}
                  </Pressable>
                  <View style={{ flex: 1 }}>
                    <TermsText template="agree_cb" size={13} />
                  </View>
                </View>
              </>
            ) : null}
            {err ? (
              <Txt w="b" size={13} color={c.red} accessibilityLiveRegion="polite">
                {err}
              </Txt>
            ) : null}
            <Btn kind="pri" label={t(mode === 'login' ? 'a_go_login' : 'a_go_reg')} onPress={submit} disabled={busy} />
          </Card>
          {mode === 'login' ? (
            <View style={{ marginTop: 14, marginHorizontal: 6 }}>
              <TermsText template="agree" center />
            </View>
          ) : null}
          <Txt w="sb" size={12} color={c.mut} style={{ marginTop: 12, marginHorizontal: 6, textAlign: 'center' }}>
            {t('local_note')}
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
