import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NotifListener from '../../modules/notif-listener';
import { useApp } from '../state/AppContext';
import { Button, Card, Chip, Field, Input, Loading, Row, SelectField, SelectSheet, Sheet, SwitchRow, Txt, type IconName } from '../ui/components';
import { formatAmountTyping, formatRupiah, parseRupiahInput } from '../domain/money';
import { MAX_START_DAY } from '../domain/dates';
import { financialAppType } from '../domain/notifParser';
import { loadDemoData } from '../services/demo';
import { syncCaptureConfig } from '../services/notifCapture';
import { requestNotificationPermission } from '../services/notifications';
import { ACCOUNT_CHOICES, accountForApp, connectApps, finishOnboarding, saveBalances, saveOnboardingStep } from '../services/onboarding';
import { loadSafe } from '../services/safe';
import { PrivacyText, ReadsAndNot } from './PrivacyScreen';
import { space } from '../ui/theme';

const CASH = 'Dompet';
type App = { packageName: string; label: string };

/** Three short steps for a new user. `onDone('restore')` opens the backup screen afterwards. */
export function Onboarding({ initialStep, onDone }: { initialStep: number; onDone: (next?: 'restore') => void }) {
  const { repo, colors: c, settings, updateSettings, notifyDataChanged } = useApp();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(initialStep);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string[]>([CASH]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [dayOpen, setDayOpen] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [apps, setApps] = useState<App[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [granted, setGranted] = useState(false);
  const [safe, setSafe] = useState<number | null>(null);
  const preset = useRef(false);

  const go = useCallback(async (n: number) => { await saveOnboardingStep(repo, n); setStep(n); }, [repo]);
  const attempt = async (f: () => Promise<void>) => {
    setBusy(true);
    try { await f(); } catch (e: any) { Alert.alert('Gagal', e?.message ?? String(e)); } finally { setBusy(false); }
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 0) return false;
      go(step - 1);
      return true;
    });
    return () => sub.remove();
  }, [step, go]);

  // What was entered before the app was closed halfway.
  useEffect(() => {
    repo.listAccounts().then((list) => {
      setChosen((v) => [...new Set([...v, ...list.map((a) => a.name)])]);
      setAmounts((v) => ({ ...Object.fromEntries(list.filter((a) => a.openingBalance > 0).map((a) => [a.name, formatAmountTyping(String(a.openingBalance))])), ...v }));
    }).catch(() => undefined);
  }, [repo]);

  useEffect(() => {
    if (step !== 2 || !NotifListener) return;
    const check = () => { NotifListener?.isAccessGranted().then(setGranted).catch(() => undefined); };
    check();
    if (!apps) {
      NotifListener.listApps().then(async (all) => {
        const found = all.filter((a) => financialAppType(a.label));
        setApps(found);
        // Only what matches an account from the step before is switched on already; the rest is the user's choice.
        if (!preset.current) {
          preset.current = true;
          const accounts = await repo.listAccounts();
          const known = (await repo.listNotifSources()).map((s) => s.packageName);
          setPicked(found.filter((a) => known.includes(a.packageName) || accountForApp(a.label, accounts)).map((a) => a.packageName));
        }
      }).catch(() => setApps([]));
    }
    const sub = AppState.addEventListener('change', (s: string) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, [step, apps, repo]);

  useEffect(() => { if (step === 3) loadSafe(repo).then((s) => setSafe(s.money > 0 ? s.left : null)).catch(() => undefined); }, [step, repo]);

  const end = (next?: 'restore') => attempt(async () => { await finishOnboarding(repo); notifyDataChanged(); onDone(next); });
  const demo = () => attempt(async () => { await loadDemoData(repo); await finishOnboarding(repo); notifyDataChanged(); onDone(); });
  const nextFromBalances = () => attempt(async () => {
    await saveBalances(repo, chosen.map((name) => ({ name, amount: parseRupiahInput(amounts[name] ?? '') ?? 0 })));
    await go(NotifListener ? 2 : 3);
  });
  const connect = async () => {
    await connectApps(repo, (apps ?? []).filter((a) => picked.includes(a.packageName)));
    await syncCaptureConfig(repo, NotifListener);
  };
  const grant = () => attempt(async () => { await connect(); await NotifListener?.openAccessSettings(); });
  const nextFromApps = () => attempt(async () => {
    await connect();
    if (picked.length) await requestNotificationPermission(); // for "untuk apa?" after a transfer
    await go(3);
  });

  const point = (icon: IconName, title: string, text: string) => (
    <Row style={{ alignItems: 'flex-start', marginBottom: space.lg }} gap={14}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={c.accent} /></View>
      <View style={{ flex: 1 }}><Txt v="bodyStrong">{title}</Txt><Txt v="small">{text}</Txt></View>
    </Row>
  );
  const day = settings.monthStartDay;

  let body: React.ReactNode;
  let footer: React.ReactNode;
  if (step === 0) {
    body = (
      <>
        <Txt v="h1" style={{ marginTop: space.xxl }}>Pengeluaran tercatat sendiri</Txt>
        <Txt v="body" color={c.textMuted} style={{ marginTop: space.sm, marginBottom: space.xxl }}>Atur sekali, sekitar 1 menit.</Txt>
        {point('notifications-outline', 'Bayar QRIS atau transfer, langsung tercatat', 'Dari notifikasi bank dan e-wallet. Tanpa login bank.')}
        {point('mic-outline', 'Bayar tunai, tinggal ngomong', '“Kopi 25 ribu, parkir 2 ribu” jadi dua catatan.')}
        {point('speedometer-outline', 'Tahu batas aman hari ini', 'Satu angka yang memperhitungkan tagihan dan gajian.')}
        {point('lock-closed-outline', 'Tidak ada akun dan server', 'Catatan disimpan di HP Anda.')}
      </>
    );
    footer = (
      <>
        <Button title="Mulai" onPress={() => go(1)} />
        <Row style={{ marginTop: space.sm }}>
          <Button small variant="ghost" title="Coba data contoh" onPress={demo} loading={busy} style={{ flex: 1 }} />
          <Button small variant="ghost" title="Punya backup" onPress={() => end('restore')} style={{ flex: 1 }} />
        </Row>
      </>
    );
  } else if (step === 1) {
    body = (
      <>
        <Txt v="h2">Uang Anda sekarang</Txt>
        <Txt v="small" style={{ marginBottom: space.lg }}>Pilih yang Anda pakai, lalu isi saldonya. Perkiraan pun cukup, bisa diubah nanti.</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg }}>
          {ACCOUNT_CHOICES.map((a) => <Chip key={a.name} label={a.name} active={chosen.includes(a.name)} onPress={() => setChosen((v) => (v.includes(a.name) ? v.filter((x) => x !== a.name) : [...v, a.name]))} />)}
        </View>
        <Card>
          {chosen.map((name) => (
            <Field key={name} label={name === CASH ? 'Dompet (tunai)' : name}>
              <Input value={amounts[name] ?? ''} onChangeText={(t) => setAmounts((v) => ({ ...v, [name]: formatAmountTyping(t) }))} keyboardType="number-pad" placeholder="Rp0" accessibilityLabel={`Saldo ${name}`} />
            </Field>
          ))}
        </Card>
        <Field label="Gajian tiap tanggal" hint="Supaya bulan dan anggaran mengikuti gajian. Biarkan tanggal 1 bila tidak tetap">
          <SelectField value={`Tanggal ${day}`} placeholder="" icon="calendar-outline" onPress={() => setDayOpen(true)} />
        </Field>
      </>
    );
    footer = <Button title="Lanjut" onPress={nextFromBalances} loading={busy} />;
  } else if (step === 2) {
    body = (
      <>
        <Txt v="h2">Catat otomatis dari notifikasi</Txt>
        <Txt v="small" style={{ marginBottom: space.lg }}>Pilih aplikasi yang boleh dibaca. Selain itu tidak dibaca.</Txt>
        <Card>
          {!apps ? <Loading /> : apps.length ? apps.map((a) => (
            <SwitchRow key={a.packageName} label={a.label} value={picked.includes(a.packageName)} onChange={(on) => setPicked((v) => (on ? [...v, a.packageName] : v.filter((x) => x !== a.packageName)))} />
          )) : <Txt v="small">Aplikasi bank atau e-wallet tidak ditemukan. Bisa ditambahkan nanti di Pengaturan → Catat otomatis dari notifikasi.</Txt>}
        </Card>
        <ReadsAndNot />
        {picked.length ? (
          <Card>
            <Txt v="bodyStrong">{granted ? 'Izin sudah aktif' : 'Satu izin dari Android'}</Txt>
            {granted ? <Txt v="small">Pembayaran berikutnya akan tercatat sendiri.</Txt> : (
              <>
                <Txt v="small" style={{ marginVertical: 4 }}>Android akan memperingatkan bahwa izin ini mencakup semua notifikasi. Peringatan itu benar, dan FinTrack sendiri yang membatasi diri pada pilihan Anda di atas. Di Android 12 ke atas, Anda biasanya juga bisa membatasinya per aplikasi di layar izin itu.</Txt>
                <Button small title="Beri izin" icon="shield-checkmark-outline" onPress={grant} loading={busy} style={{ marginTop: space.sm }} />
                <Txt v="tiny" style={{ marginTop: space.md }}>Tombolnya abu-abu? Buka info aplikasi, ketuk titik tiga, pilih “Izinkan setelan terbatas”, lalu ulangi.</Txt>
                <Button small variant="ghost" title="Buka info aplikasi" onPress={() => { NotifListener?.openAppInfo().catch(() => undefined); }} />
              </>
            )}
          </Card>
        ) : null}
        <Button small variant="ghost" title="Baca kebijakan privasi" onPress={() => setPrivacy(true)} />
      </>
    );
    footer = granted || !picked.length
      ? <Button title={picked.length ? 'Lanjut' : 'Lanjut tanpa ini'} onPress={nextFromApps} loading={busy} />
      : <Button title="Nanti saja" variant="secondary" onPress={nextFromApps} loading={busy} />;
  } else {
    body = (
      <View style={{ paddingTop: space.xxl }}>
        <Txt v="h1">Siap dipakai</Txt>
        {safe !== null ? (
          <Card style={{ marginTop: space.lg }}>
            <Txt v="small">Aman dibelanjakan hari ini</Txt>
            <Txt v="h1" color={c.income}>{formatRupiah(safe)}</Txt>
            <Txt v="small">Dihitung dari saldo dibagi sisa hari sampai {day > 1 ? 'gajian' : 'akhir bulan'}. Tagihan rutin bisa ditambahkan nanti.</Txt>
          </Card>
        ) : null}
        <Txt v="bodyStrong" style={{ marginTop: space.lg, marginBottom: space.md }}>Coba satu hal dulu</Txt>
        {picked.length && granted ? point('qr-code-outline', 'Bayar dengan QRIS seperti biasa', 'Buka FinTrack sesudahnya. Kalau tidak muncul, aplikasi bank Anda mungkin tidak memberi notifikasi untuk itu.')
          : point('mic-outline', 'Catat belanja terakhir Anda', 'Ketuk mikrofon di Dashboard, atau tulis “kopi 25rb”.')}
      </View>
    );
    footer = <Button title="Buka Dashboard" onPress={() => end()} loading={busy} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      {step > 0 && step < 3 ? (
        <Row style={{ paddingHorizontal: space.lg, paddingTop: space.md }}>
          <Pressable onPress={() => go(step - 1)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Kembali"><Ionicons name="arrow-back" size={22} color={c.text} /></Pressable>
          <Txt v="small">Langkah {step} dari 2</Txt>
        </Row>
      ) : null}
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">{body}</ScrollView>
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.lg + insets.bottom, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.bg }}>{footer}</View>
      <SelectSheet visible={dayOpen} onClose={() => setDayOpen(false)} title="Gajian tiap tanggal" value={String(day)}
        options={Array.from({ length: MAX_START_DAY }, (_, i) => ({ value: String(i + 1), label: `Tanggal ${i + 1}` }))} onSelect={(v) => { updateSettings({ monthStartDay: Number(v) }); }} />
      <Sheet visible={privacy} onClose={() => setPrivacy(false)} title="Kebijakan privasi"><PrivacyText /></Sheet>
    </View>
  );
}
