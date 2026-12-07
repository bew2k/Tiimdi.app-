import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Btn, Card, Field, Header, ListRow, Screen, Txt } from '@/components/ui';
import { errorText, useAuth } from '@/state/auth';
import { useSaved } from '@/state/saved';
import { useSettings } from '@/state/settings';
import { useToast } from '@/state/toast';

/** Profile: name and status, counters, sign in / out, delete the account. */
export default function ProfileScreen() {
  const { c, t, tk } = useSettings();
  const { user, profile, saveProfile, logout, deleteAccount, refresh } = useAuth();
  const saved = useSaved();
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // counters come from /auth/me: fetch them again whenever the screen opens (saved deals may have synced since)
  const signedIn = !!user;
  useFocusEffect(
    useCallback(() => {
      if (signedIn) refresh();
    }, [signedIn, refresh]),
  );

  const shownName = (user ? profile.name || user.display_name || user.username : profile.name) || t('guest');
  const role = user ? t(`role_${user.role}` as 'role_user') : t('role_user');
  const stats: [number, string][] = [
    [user?.stats?.saved_count ?? saved.list.length, t('st_saved')],
    [user?.stats?.upvotes_count ?? profile.conf, t('st_conf')],
    [user ? user.points : profile.conf * 2, t('st_pts')],
  ];

  const startEdit = () => {
    setName(profile.name || (user ? user.display_name || user.username : ''));
    setStatus(profile.status);
    setMode('edit');
  };

  const saveEdit = () => {
    saveProfile({ name: name.trim().slice(0, 40), status: status.trim().slice(0, 80) });
    setMode('view');
  };

  const doDelete = async () => {
    if (!pass) return setErr(t('pass_need'));
    setBusy(true);
    const e = await deleteAccount(pass);
    setBusy(false);
    if (e) return setErr(errorText(e, tk));
    saved.clearAll();
    setPass('');
    setMode('view');
    toast(t('deleted'));
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Header title={t('nav_profile')} back />

          <View style={styles.hero}>
            <Avatar name={shownName} size={84} ring />
            <Txt w="xb" size={22} style={{ marginTop: 12, textAlign: 'center' }}>
              {shownName}
            </Txt>
            <View style={[styles.badge, { backgroundColor: c.lav }]}>
              <Txt w="xb" size={12} color={c.pri}>
                {role}
                {user ? '' : ` · ${t('guest_tag')}`}
              </Txt>
            </View>
            <Txt w="sb" size={14} color={c.mut} style={{ marginTop: 8, textAlign: 'center' }}>
              {profile.status || t('status_def')}
            </Txt>
          </View>

          <View style={styles.stats}>
            {stats.map(([n, label]) => (
              <Card key={label} style={styles.stat} accessible accessibilityLabel={`${n} ${label}`}>
                <Txt w="k" size={22}>
                  {n}
                </Txt>
                <Txt w="b" size={12} color={c.mut}>
                  {label}
                </Txt>
              </Card>
            ))}
          </View>

          {mode === 'edit' ? (
            <Card style={styles.form}>
              <Field label={t('p_name')} value={name} onChangeText={setName} maxLength={40} autoComplete="name" />
              <Field label={t('p_status')} value={status} onChangeText={setStatus} maxLength={80} placeholder={t('status_def')} />
              <Txt w="sb" size={12} color={c.mut}>
                {t('p_local')}
              </Txt>
              <View style={styles.btns}>
                <Btn kind="pri" label={t('p_save')} onPress={saveEdit} style={{ flex: 1 }} />
                <Btn label={t('cancel')} onPress={() => setMode('view')} style={{ flex: 1 }} />
              </View>
            </Card>
          ) : null}

          {mode === 'delete' ? (
            <Card style={styles.form}>
              <Txt w="xb" size={17} accessibilityRole="header">
                {t('del_title')}
              </Txt>
              <Txt w="sb" size={14} color={c.mut} lh={1.45}>
                {t('del_text')}
              </Txt>
              <Field
                label={t('a_pass')}
                value={pass}
                onChangeText={(v) => {
                  setPass(v);
                  setErr('');
                }}
                secureTextEntry
                autoComplete="current-password"
                autoCapitalize="none"
                onSubmitEditing={doDelete}
              />
              {err ? (
                <Txt w="b" size={13} color={c.red} accessibilityLiveRegion="polite">
                  {err}
                </Txt>
              ) : null}
              {/* stacked: the long labels would be cut off side by side in the low-vision mode */}
              <View style={{ gap: 8 }}>
                <Btn kind="danger" label={t('del_go')} onPress={doDelete} disabled={busy} style={{ backgroundColor: c.soft }} />
                <Btn
                  label={t('cancel')}
                  onPress={() => {
                    setMode('view');
                    setPass('');
                    setErr('');
                  }}
                />
              </View>
            </Card>
          ) : null}

          <Card style={{ paddingHorizontal: 16, marginTop: 14 }}>
            <ListRow label={t('edit_profile')} onPress={startEdit} />
            {user ? (
              <>
                <ListRow
                  label={t('logout', user.display_name || user.username)}
                  onPress={() => {
                    logout();
                    toast(t('logged_out'));
                  }}
                />
                <ListRow
                  label={t('del_acc')}
                  danger
                  last
                  onPress={() => {
                    setErr('');
                    setMode('delete');
                  }}
                />
              </>
            ) : (
              <ListRow label={t('login_reg')} last onPress={() => router.push('/auth')} />
            )}
          </Card>

          {!user ? (
            <Txt w="sb" size={12} color={c.mut} style={{ marginTop: 12, marginHorizontal: 6, textAlign: 'center' }}>
              {t('local_note')}
            </Txt>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 8 },
  badge: { borderRadius: 99, paddingHorizontal: 12, paddingVertical: 4, marginTop: 8 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 18 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 14, gap: 2 },
  form: { padding: 16, gap: 12, marginTop: 14 },
  btns: { flexDirection: 'row', gap: 8 },
});
