import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import NotifListener, { type InstalledApp } from '../../modules/notif-listener';
import { useApp, useData } from '../state/AppContext';
import {
  Button, Card, EmptyState, Field, InfoNote, Input, ListItem, Loading, Pill, Row, Screen, SectionHeader, Segmented,
  SelectSheet, Sheet, SwitchRow, Txt, TxRow, toneColors,
} from '../ui/components';
import { formatRupiah } from '../domain/money';
import { jakartaDateTime, relativeDayLabel } from '../domain/dates';
import { financialAppType, parseNotification } from '../domain/notifParser';
import type { NotifCapture, NotifSource } from '../domain/types';
import { approveCapture, ENABLED_KEY, isCaptureEnabled, processPending, syncCaptureConfig } from '../services/notifCapture';
import { requestNotificationPermission } from '../services/notifications';
import { isAskEnabled, listRecipients, saveContact, setAskEnabled, type Recipient } from '../services/transfers';
import { space } from '../ui/theme';

const KIND_LABEL: Record<NotifCapture['kind'], string> = {
  payment: 'Pembayaran', transfer_out: 'Transfer keluar', topup: 'Top up', withdrawal: 'Tarik tunai', incoming: 'Uang masuk',
};
const NEW_ACCOUNT = '__new__';

export function NotifCaptureScreen() {
  const nav = useNavigation<any>();
  const { repo, colors: c, settings, notifyDataChanged } = useApp();
  const [granted, setGranted] = useState<boolean | null>(null);
  const [history, setHistory] = useState<'recorded' | 'ignored'>('recorded');
  const [accountFor, setAccountFor] = useState<NotifSource | null>(null);
  const [picking, setPicking] = useState(false);
  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [query, setQuery] = useState('');
  const [sample, setSample] = useState('');
  const [person, setPerson] = useState<{ r: Recipient; label: string; ask: boolean } | null>(null);
  const [allPeople, setAllPeople] = useState(false);

  const data = useData(async (r) => ({
    enabled: await isCaptureEnabled(r), sources: await r.listNotifSources(), accounts: await r.listAccounts(false),
    ask: await isAskEnabled(r), people: await listRecipients(r),
    review: await r.listCaptures('review'), recorded: await r.listCaptures('recorded', 30), ignored: await r.listCaptures('ignored', 30),
  }));
  const d = data.data;

  const checkAccess = useCallback(() => { NotifListener?.isAccessGranted().then(setGranted).catch(() => setGranted(false)); }, []);
  useEffect(() => {
    checkAccess();
    // The permission is granted on a system screen; refresh when the user comes back.
    const sub = AppState.addEventListener('change', (s: string) => { if (s === 'active') checkAccess(); });
    return () => sub.remove();
  }, [checkAccess]);

  if (!NotifListener) {
    return <Screen><EmptyState icon="notifications-off-outline" title="Tidak tersedia" message="Fitur ini hanya berjalan di aplikasi FinTrack yang terpasang di HP Android." /></Screen>;
  }
  if (!d) return <Screen><Loading /></Screen>;

  const native = NotifListener;
  const fail = (e: any) => Alert.alert('Gagal', e?.message ?? String(e));

  const toggle = async (on: boolean) => {
    try {
      if (!on) await processPending(repo, native);
      await repo.setSetting(ENABLED_KEY, on ? '1' : '0');
      await syncCaptureConfig(repo, native);
      if (!on) await native.clearPending();
      if (on && (await isAskEnabled(repo))) await requestNotificationPermission();
      notifyDataChanged();
    } catch (e) { fail(e); }
  };

  const toggleAsk = async (on: boolean) => {
    try {
      await setAskEnabled(repo, on);
      await syncCaptureConfig(repo, native);
      notifyDataChanged();
      if (on && !(await requestNotificationPermission())) {
        Alert.alert('Izin notifikasi belum aktif', 'FinTrack tetap bertanya di Dashboard. Supaya bisa bertanya langsung setelah transfer, aktifkan notifikasi FinTrack di pengaturan HP.', [
          { text: 'Nanti', style: 'cancel' }, { text: 'Buka pengaturan', onPress: () => { native.openAppInfo(); } }]);
      }
    } catch (e) { fail(e); }
  };
  const savePerson = async () => {
    if (!person) return;
    try {
      await saveContact(repo, person.r.merchant, person.label, person.ask);
      await syncCaptureConfig(repo, native);
      setPerson(null);
      notifyDataChanged();
    } catch (e) { fail(e); }
  };

  const openPicker = () => {
    setQuery('');
    setPicking(true);
    if (!apps) native.listApps().then(setApps).catch((e: any) => { setPicking(false); fail(e); });
  };

  const saveAccount = async (value: string) => {
    const src = accountFor;
    if (!src) return;
    try {
      const type = financialAppType(src.label) ?? 'other';
      const accountId = value === NEW_ACCOUNT ? await repo.createAccount({ name: src.label, type, openingBalance: 0 }) : value;
      await repo.saveNotifSource({ ...src, accountId });
      await syncCaptureConfig(repo, native);
      notifyDataChanged();
    } catch (e) { fail(e); }
  };

  const approve = async (r: NotifCapture) => {
    try {
      if (await approveCapture(repo, r)) notifyDataChanged();
      else nav.navigate('TxForm', { captureId: r.id }); // account or category still missing
    } catch (e) { fail(e); }
  };

  const removeSource = (s: NotifSource) =>
    Alert.alert(`Berhenti membaca ${s.label}?`, 'Transaksi yang sudah tercatat tidak dihapus.', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Berhenti', style: 'destructive', onPress: async () => { await repo.deleteNotifSource(s.packageName); await syncCaptureConfig(repo, native); notifyDataChanged(); } },
    ]);

  const when = (ms: number) => { const t = jakartaDateTime(ms); return `${relativeDayLabel(t.date, settings.dateFormat)} · ${t.time}`; };
  const accountName = (id: string | null) => d.accounts.find((a) => a.id === id)?.name;
  const chosen = new Set(d.sources.map((s) => s.packageName));
  const q = query.trim().toLowerCase();
  const available = (apps ?? []).filter((a) => !chosen.has(a.packageName) && (!q || a.label.toLowerCase().includes(q)));
  const suggested = available.filter((a) => financialAppType(a.label));
  const others = available.filter((a) => !financialAppType(a.label));
  const warn = toneColors(c, 'warning');
  const parsed = sample.trim() ? parseNotification('', sample) : null;

  const appRow = (a: InstalledApp, i: number, list: InstalledApp[]) => (
    <ListItem key={a.packageName} title={a.label} icon={financialAppType(a.label) ? 'wallet-outline' : 'apps-outline'} last={i === list.length - 1}
      onPress={() => { setPicking(false); setAccountFor({ packageName: a.packageName, label: a.label, accountId: null }); }} />
  );

  return (
    <Screen>
      <Card>
        <SwitchRow label="Catat otomatis" hint="Baca notifikasi pembayaran dari aplikasi yang Anda pilih" value={d.enabled} onChange={toggle} />
        {d.enabled ? <SwitchRow label="Tanya tujuan transfer" hint="Setelah Anda transfer ke orang, FinTrack bertanya untuk apa" value={d.ask} onChange={toggleAsk} /> : null}
      </Card>

      {d.enabled && granted === false ? (
        <Card style={{ backgroundColor: warn.bg }}>
          <Txt v="bodyStrong">Izin akses notifikasi belum aktif</Txt>
          <Txt v="small" color={c.text} style={{ marginTop: 4 }}>Ketuk tombol di bawah, lalu aktifkan FinTrack. Android akan memperingatkan bahwa izin ini mencakup semua notifikasi. FinTrack hanya membaca aplikasi yang Anda pilih.</Txt>
          <Button title="Beri izin" icon="shield-checkmark-outline" style={{ marginTop: space.md }} onPress={() => native.openAccessSettings().catch(fail)} />
          <Txt v="small" color={c.text} style={{ marginTop: space.md }}>Tombolnya abu-abu atau ditolak? Buka info aplikasi, ketuk menu titik tiga, pilih “Izinkan setelan terbatas”, lalu ulangi.</Txt>
          <Button small title="Buka info aplikasi" variant="secondary" style={{ marginTop: space.sm, alignSelf: 'flex-start' }} onPress={() => native.openAppInfo().catch(fail)} />
        </Card>
      ) : null}

      {d.review.length ? (
        <>
          <SectionHeader title={`Perlu dicek (${d.review.length})`} subtitle="Belum masuk catatan. Pilihan Anda dipakai untuk notifikasi serupa berikutnya" />
          {d.review.map((r) => (
            <Card key={r.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Txt v="bodyStrong" numberOfLines={1}>{r.merchant ?? KIND_LABEL[r.kind]}</Txt>
                  <Txt v="small" numberOfLines={1}>{r.appLabel} · {when(r.postedAt)}</Txt>
                </View>
                <Txt v="bodyStrong">{formatRupiah(r.amount)}</Txt>
              </Row>
              {r.reason ? <View style={{ marginTop: 8 }}><Pill text={r.reason} color={warn.fg} bg={warn.bg} /></View> : null}
              <Txt v="small" numberOfLines={3} style={{ marginTop: 8 }}>{[r.title, r.body].filter(Boolean).join(' — ')}</Txt>
              <Row style={{ marginTop: space.md }}>
                <Button small title="Catat" icon="checkmark" style={{ flex: 1 }} onPress={() => approve(r)} />
                <Button small title="Ubah" variant="secondary" style={{ flex: 1 }} onPress={() => nav.navigate('TxForm', { captureId: r.id })} />
                <Button small title="Abaikan" variant="secondary" style={{ flex: 1 }} onPress={async () => { await repo.ignoreCapture(r.id); notifyDataChanged(); }} />
              </Row>
            </Card>
          ))}
        </>
      ) : null}

      <SectionHeader title="Aplikasi yang dibaca" action="Tambah" onAction={openPicker} />
      <Card>
        {d.sources.length ? d.sources.map((s, i) => (
          <ListItem key={s.packageName} icon="notifications-outline" title={s.label} last={i === d.sources.length - 1}
            subtitle={accountName(s.accountId) ? `Dicatat ke akun ${accountName(s.accountId)}` : 'Akun belum dipilih, ketuk untuk memilih'}
            onPress={() => setAccountFor(s)}
            right={<Button small title="Hapus" variant="ghost" onPress={() => removeSource(s)} />} />
        )) : (
          <EmptyState icon="notifications-outline" title="Belum ada aplikasi" message="Pilih aplikasi bank atau e-wallet yang Anda pakai untuk QRIS dan transfer." action="Tambah aplikasi" onAction={openPicker} />
        )}
      </Card>

      {d.people.length ? (
        <>
          <SectionHeader title="Penerima transfer" subtitle="Beri nama, misalnya Istri, untuk melihat totalnya per bulan" />
          <Card>
            {(allPeople ? d.people : d.people.slice(0, 5)).map((p, i, l) => (
              <ListItem key={p.merchant} icon={p.contact?.label ? 'heart-outline' : 'person-outline'} title={p.contact?.label || p.merchant} last={i === l.length - 1}
                subtitle={`${p.contact?.label ? `${p.merchant} · ` : ''}bulan ini ${formatRupiah(p.month)}`} onPress={() => setPerson({ r: p, label: p.contact?.label ?? '', ask: p.contact?.ask ?? true })} />
            ))}
            {d.people.length > 5 ? <Button small variant="ghost" title={allPeople ? 'Ringkas' : `Lihat semua (${d.people.length})`} onPress={() => setAllPeople(!allPeople)} /> : null}
          </Card>
        </>
      ) : null}

      <SectionHeader title="Riwayat" />
      <Segmented value={history} onChange={setHistory} options={[{ value: 'recorded', label: 'Tercatat' }, { value: 'ignored', label: 'Diabaikan' }]} style={{ marginBottom: space.md }} />
      <Card>
        {d[history].length ? d[history].map((h, i) => (
          <ListItem key={h.id} title={`${formatRupiah(h.amount)} · ${h.merchant ?? KIND_LABEL[h.kind]}`} last={i === d[history].length - 1}
            icon={history === 'recorded' ? 'checkmark-circle-outline' : 'remove-circle-outline'} iconColor={history === 'recorded' ? undefined : c.textMuted}
            subtitle={`${h.appLabel} · ${when(h.postedAt)}${history === 'ignored' ? ` · ${h.reason ?? ''}` : h.txId ? '' : ' · transaksi sudah dihapus'}`}
            onPress={h.txId ? () => nav.navigate('TxForm', { id: h.txId }) : history === 'ignored' && h.amount > 0 ? () => nav.navigate('TxForm', { captureId: h.id }) : undefined} />
        )) : <Txt v="small">{history === 'recorded' ? 'Belum ada transaksi yang tercatat otomatis.' : 'Belum ada notifikasi yang diabaikan.'}</Txt>}
      </Card>

      <SectionHeader title="Coba baca teks" subtitle="Tempel isi notifikasi untuk melihat hasil bacaannya. Tidak ada yang dicatat." />
      <Card>
        <Input value={sample} onChangeText={setSample} multiline placeholder="Contoh: Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil" style={{ minHeight: 70, textAlignVertical: 'top' }} />
        {parsed ? (
          <View style={{ marginTop: space.md }}>
            <Txt v="bodyStrong">{parsed.verdict === 'record' ? 'Akan dicatat otomatis' : parsed.verdict === 'review' ? 'Masuk ke Perlu dicek' : 'Akan diabaikan'}</Txt>
            <Txt v="small">{[parsed.amount ? formatRupiah(parsed.amount) : null, KIND_LABEL[parsed.kind], parsed.merchant, parsed.reason].filter(Boolean).join(' · ')}</Txt>
          </View>
        ) : null}
      </Card>

      <InfoNote icon="lock-closed-outline">Notifikasi diproses di HP ini saja. Kode OTP dan notifikasi tanpa nominal tidak disimpan, dan nomor rekening serta saldo disamarkan. Transaksi muncul saat FinTrack dibuka.</InfoNote>

      <Sheet visible={picking} onClose={() => setPicking(false)} title="Pilih aplikasi">
        {!apps ? <Loading /> : (
          <>
            <Field label="Cari"><Input value={query} onChangeText={setQuery} placeholder="Nama aplikasi" autoCapitalize="none" /></Field>
            {suggested.length ? <SectionHeader title="Bank & e-wallet" /> : null}
            {suggested.map(appRow)}
            {others.length ? <SectionHeader title="Aplikasi lain" subtitle="Pilih aplikasi pesan hanya jika bank Anda mengirim SMS transaksi" /> : null}
            {others.map(appRow)}
            {!available.length ? <Txt v="small">Aplikasi tidak ditemukan.</Txt> : null}
          </>
        )}
      </Sheet>
      <Sheet visible={!!person} onClose={() => setPerson(null)} title={person?.r.contact?.label || person?.r.merchant}>
        {person ? (
          <>
            <Txt v="small">Transfer bulan ini</Txt>
            <Txt v="h2" style={{ marginBottom: space.md }}>{formatRupiah(person.r.month)}</Txt>
            <Field label="Nama panggilan" hint={`Dipakai untuk semua transfer ke ${person.r.merchant}, termasuk yang sudah tercatat`}>
              <Input value={person.label} onChangeText={(t) => setPerson({ ...person, label: t })} placeholder="Istri" accessibilityLabel="Nama panggilan" maxLength={30} />
            </Field>
            <SwitchRow label="Tanya untuk apa" hint="Matikan bila tujuannya selalu sama" value={person.ask} onChange={(v) => setPerson({ ...person, ask: v })} />
            <Button title="Simpan" icon="checkmark" onPress={savePerson} style={{ marginBottom: space.md }} />
            {person.r.items.slice(0, 20).map((t, i, l) => <TxRow key={t.id} tx={t} last={i === l.length - 1} onPress={() => { setPerson(null); nav.navigate('TxForm', { id: t.id }); }} />)}
          </>
        ) : null}
      </Sheet>
      <SelectSheet visible={!!accountFor} onClose={() => setAccountFor(null)} title={`Akun untuk ${accountFor?.label ?? ''}`} value={accountFor?.accountId}
        options={[
          ...d.accounts.map((a) => ({ value: a.id, label: a.name, icon: 'wallet-outline', color: a.color })),
          { value: NEW_ACCOUNT, label: `Buat akun baru “${accountFor?.label ?? ''}”`, subtitle: 'Saldo awal Rp0, bisa diubah di menu Akun', icon: 'add-outline' },
        ]}
        onSelect={saveAccount} />
    </Screen>
  );
}
