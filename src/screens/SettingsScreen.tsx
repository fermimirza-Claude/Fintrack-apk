import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useApp, useData } from '../state/AppContext';
import { Button, Card, Field, InfoNote, Input, ListItem, Screen, SectionHeader, Segmented, SelectSheet, Sheet, SwitchRow, Txt } from '../ui/components';
import { MAX_START_DAY } from '../domain/dates';
import { loadDemoData } from '../services/demo';
import { PANEL_KEY, SUMMARY_KEY, syncPanel } from '../services/panel';
import { requestNotificationPermission, syncReminders } from '../services/notifications';
import { syncCaptureConfig } from '../services/notifCapture';
import NotifListener from '../../modules/notif-listener';
import { space } from '../ui/theme';

export default function SettingsScreen() {
  const nav = useNavigation<any>();
  const { repo, colors: c, settings, updateSettings, notifyDataChanged } = useApp();
  const [wipeOpen, setWipeOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [dayOpen, setDayOpen] = useState(false);
  const info = useData(async (r) => ({ hasDemo: await r.hasDemoData(), count: await r.transactionCount(), accounts: (await r.listAccounts()).length, recurring: (await r.listRecurring()).length, review: await r.captureCount('review'), panel: (await r.getSetting(PANEL_KEY)) === '1', summary: (await r.getSetting(SUMMARY_KEY)) === '1' }));

  const pinWidget = async () => {
    const ok = await NotifListener?.pinVoiceWidget().catch(() => false);
    if (!ok) Alert.alert('Pasang secara manual', 'Tekan lama layar utama HP, pilih Widget, cari FinTrack, lalu seret “Catat pakai suara” ke layar.');
  };
  const togglePanel = async (key: string, on: boolean) => {
    try {
      if (on && !(await requestNotificationPermission())) {
        Alert.alert('Izin notifikasi diperlukan', 'Aktifkan notifikasi FinTrack di pengaturan HP, lalu coba lagi.', [
          { text: 'Batal', style: 'cancel' }, { text: 'Buka pengaturan', onPress: () => { NotifListener?.openAppInfo(); } }]);
        return;
      }
      await repo.setSetting(key, on ? '1' : '0');
      await syncPanel(repo, NotifListener);
      notifyDataChanged();
    } catch (e: any) { Alert.alert('Gagal', e?.message ?? String(e)); }
  };

  const toggleDemo = () => {
    if (info.data?.hasDemo) {
      Alert.alert('Hapus data contoh?', 'Semua transaksi, anggaran, akun, dan transaksi berulang yang ditandai sebagai contoh akan dihapus. Data asli Anda tetap aman.', [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus data contoh', style: 'destructive', onPress: async () => { await repo.clearDemoData(); notifyDataChanged(); } },
      ]);
    } else {
      Alert.alert('Isi data contoh?', 'Data contoh 3 bulan terakhir akan ditambahkan dengan tanda khusus agar dapat dihapus kapan saja.', [
        { text: 'Batal', style: 'cancel' },
        { text: 'Isi', onPress: async () => { setBusy(true); try { await loadDemoData(repo); notifyDataChanged(); } finally { setBusy(false); } } },
      ]);
    }
  };

  const startWipe = () =>
    Alert.alert('Hapus seluruh data?', 'Semua transaksi, akun, kategori, anggaran, dan transaksi berulang akan dihapus permanen dari perangkat ini. Sebaiknya buat backup terlebih dahulu.', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Buat backup dulu', onPress: () => nav.navigate('Backup') },
      { text: 'Lanjutkan', style: 'destructive', onPress: () => { setConfirmText(''); setWipeOpen(true); } },
    ]);

  const doWipe = async () => {
    setBusy(true);
    try {
      await repo.wipeAll(false);
      await syncReminders(repo);
      await syncCaptureConfig(repo, NotifListener);
      await NotifListener?.clearPending();
      setWipeOpen(false);
      notifyDataChanged();
      Alert.alert('Selesai', 'Seluruh data telah dihapus. Kategori bawaan dan akun "Dompet" dibuat ulang.');
    } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Card>
        <ListItem icon="person-outline" title={settings.profileName || 'Profil pengguna'} subtitle="Nama tampilan & informasi data" onPress={() => nav.navigate('Profile')} last />
      </Card>

      <SectionHeader title="Keuangan" />
      <Card>
        <ListItem icon="wallet-outline" title="Akun" subtitle={info.data ? `${info.data.accounts} akun · tunai, bank, e-wallet, kartu kredit` : undefined} onPress={() => nav.navigate('Accounts')} />
        <ListItem icon="pricetags-outline" title="Kategori" subtitle="Kategori & subkategori pemasukan/pengeluaran" onPress={() => nav.navigate('Categories')} />
        <ListItem icon="repeat-outline" title="Transaksi berulang & pengingat" subtitle={info.data ? `${info.data.recurring} jadwal` : undefined} onPress={() => nav.navigate('Recurring')} />
        <ListItem icon="people-outline" title="Utang & patungan" subtitle="Siapa berutang, dan sudah lunas atau belum" onPress={() => nav.navigate('Debts')} />
        <ListItem icon="flag-outline" title="Target tabungan" subtitle="Dana darurat, liburan, dan lainnya" onPress={() => nav.navigate('Goals')} />
        <ListItem icon="calendar-outline" title="Awal bulan keuangan" subtitle={settings.monthStartDay > 1 ? `Tanggal ${settings.monthStartDay}, mengikuti gajian` : 'Tanggal 1'} onPress={() => setDayOpen(true)} />
        <ListItem icon="notifications-outline" title="Catat otomatis dari notifikasi" subtitle={info.data?.review ? `${info.data.review} perlu dicek` : 'QRIS & transfer dari bank atau e-wallet'} onPress={() => nav.navigate('NotifCapture')} last />
      </Card>

      {NotifListener ? (
        <>
          <SectionHeader title="Bantu mencatat" />
          <Card>
            <SwitchRow label="Catat dari panel notifikasi" hint="Tarik panel atas HP, lalu ketuk Bicara atau Tulis" value={!!info.data?.panel} onChange={(v) => togglePanel(PANEL_KEY, v)} />
            <SwitchRow label="Ringkasan malam" hint="Sekitar jam 21.00 WIB: pengeluaran hari ini dan yang perlu dicek" value={!!info.data?.summary} onChange={(v) => togglePanel(SUMMARY_KEY, v)} />
            <ListItem icon="mic-outline" title="Pasang widget mikrofon" subtitle="Tombol suara di layar utama HP" onPress={pinWidget} last />
          </Card>
        </>
      ) : null}

      <SectionHeader title="Tampilan" />
      <Card>
        <Field label="Tema">
          <Segmented value={settings.theme} onChange={(v) => updateSettings({ theme: v })} options={[{ value: 'system', label: 'Sistem' }, { value: 'light', label: 'Terang' }, { value: 'dark', label: 'Gelap' }]} />
        </Field>
        <Field label="Format tanggal">
          <Segmented value={settings.dateFormat} onChange={(v) => updateSettings({ dateFormat: v })} options={[{ value: 'short', label: '23 Okt 2026' }, { value: 'numeric', label: '23/10/2026' }]} />
        </Field>
        <ListItem icon="cash-outline" title="Mata uang utama" subtitle="Rupiah (IDR) · format Rp1.250.000" right={<Txt v="smallStrong">IDR</Txt>} last />
      </Card>

      <SectionHeader title="Keamanan & privasi" />
      <Card>
        <ListItem icon="lock-closed-outline" title="PIN & biometrik" subtitle={settings.lockEnabled ? `Aktif${settings.biometricEnabled ? ' · sidik jari/wajah' : ''}` : 'Tidak aktif'} onPress={() => nav.navigate('Security')} />
        <ListItem icon="shield-checkmark-outline" title="Kebijakan privasi" subtitle="Apa yang dibaca, disimpan, dan tidak pernah diminta" onPress={() => nav.navigate('Privacy')} last />
      </Card>

      <SectionHeader title="Data" />
      <Card>
        <ListItem icon="cloud-download-outline" title="Backup, restore, ekspor & impor" subtitle="JSON, CSV, PDF" onPress={() => nav.navigate('Backup')} />
        <ListItem icon="flask-outline" title={info.data?.hasDemo ? 'Hapus data contoh' : 'Isi data contoh'} subtitle={info.data?.hasDemo ? 'Data contoh sedang aktif' : 'Untuk mencoba fitur tanpa data asli'} onPress={busy ? undefined : toggleDemo} />
        <ListItem icon="trash-outline" title="Hapus seluruh data" subtitle="Konfirmasi berlapis" danger onPress={startWipe} last />
      </Card>

      <InfoNote icon="phone-portrait-outline">FinTrack tidak punya server. Data disimpan di HP ini, dan bisa ikut tercadang ke akun Google Anda bila pencadangan Android aktif. Gunakan Backup untuk mengamankan atau memindahkannya.</InfoNote>
      <Txt v="tiny" center>FinTrack 1.6.0</Txt>

      <SelectSheet visible={dayOpen} onClose={() => setDayOpen(false)} title="Bulan dimulai tanggal" value={String(settings.monthStartDay)}
        options={Array.from({ length: MAX_START_DAY }, (_, i) => ({ value: String(i + 1), label: `Tanggal ${i + 1}`, subtitle: i === 0 ? 'Seperti kalender biasa' : i + 1 === 25 ? 'Contoh: Oktober = 25 Sep – 24 Okt' : undefined }))}
        onSelect={async (v) => { await updateSettings({ monthStartDay: Number(v) }); notifyDataChanged(); }} />
      <Sheet visible={wipeOpen} onClose={() => setWipeOpen(false)} title="Konfirmasi terakhir">
        <Txt v="body" style={{ marginBottom: space.md }}>Ketik <Txt v="bodyStrong" color={c.expense}>HAPUS</Txt> untuk menghapus {info.data?.count ?? 0} transaksi dan seluruh data lain secara permanen.</Txt>
        <Input value={confirmText} onChangeText={setConfirmText} autoCapitalize="characters" placeholder="HAPUS" />
        <View style={{ height: space.md }} />
        <Button title="Hapus permanen" variant="danger" disabled={confirmText.trim() !== 'HAPUS'} loading={busy} onPress={doWipe} />
      </Sheet>
    </Screen>
  );
}
