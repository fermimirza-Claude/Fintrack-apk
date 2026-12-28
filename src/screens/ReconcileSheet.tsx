import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { Button, Field, InfoNote, Input, Row, Sheet, Txt } from '../ui/components';
import { formatAmountTyping, formatRupiah, parseRupiahInput } from '../domain/money';
import { recordedBalance, reconcile } from '../services/reconcile';
import { space } from '../ui/theme';

/** Asks for the real balance, shows the difference, and records it only after the user confirms. */
export function ReconcileSheet({ accountId, onClose }: { accountId: string | null; onClose: () => void }) {
  const { repo, colors: c, notifyDataChanged } = useApp();
  const [info, setInfo] = useState<{ name: string; card: boolean; balance: number } | null>(null);
  const [actual, setActual] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setInfo(null); setActual(''); setTitle('');
    if (!accountId) return;
    let live = true;
    (async () => {
      const a = (await repo.listAccounts()).find((x) => x.id === accountId);
      const balance = await recordedBalance(repo, accountId);
      if (live && a) setInfo({ name: a.name, card: a.type === 'credit_card', balance });
    })().catch((e: any) => { Alert.alert('Gagal', e?.message ?? String(e)); onClose(); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, repo]);

  const typed = actual.trim() ? parseRupiahInput(actual) : null;
  // A card is a debt: the user types the bill, which is a negative balance.
  const real = typed === null || !info ? null : info.card ? -typed : typed;
  const diff = real === null || !info ? null : real - info.balance;

  const save = async () => {
    if (!accountId || real === null) return;
    setBusy(true);
    try { await reconcile(repo, accountId, real, title); notifyDataChanged(); onClose(); } catch (e: any) { Alert.alert('Gagal', e?.message ?? String(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet visible={!!accountId} onClose={onClose} title={`Cocokkan ${info?.name ?? 'saldo'}`}>
      {info ? (
        <>
          <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
            <Txt v="body">{info.card ? 'Tagihan di FinTrack' : 'Saldo di FinTrack'}</Txt>
            <Txt v="bodyStrong">{formatRupiah(info.card ? -info.balance : info.balance)}</Txt>
          </Row>
          <Field label={info.card ? 'Tagihan sebenarnya' : 'Saldo sebenarnya'} hint={info.card ? 'Lihat di aplikasi kartu kredit Anda' : 'Hitung isi dompet, atau lihat di aplikasi bank'}>
            <Input value={actual} onChangeText={(t) => setActual(formatAmountTyping(t))} keyboardType="number-pad" placeholder="0" accessibilityLabel="Saldo sebenarnya" autoFocus />
          </Field>
          {diff === 0 ? <InfoNote icon="checkmark-circle-outline">Sudah cocok. Tidak ada yang perlu dicatat.</InfoNote> : null}
          {diff ? (
            <View>
              <Txt v="bodyStrong" color={diff < 0 ? c.expense : c.income}>{diff < 0 ? 'Kurang' : 'Lebih'} {formatRupiah(Math.abs(diff))}</Txt>
              <Txt v="small" style={{ marginBottom: space.md }}>{diff < 0 ? 'Mungkin ada pengeluaran yang belum dicatat.' : 'Mungkin ada pemasukan yang belum dicatat.'} Selisihnya masuk laporan sebagai {diff < 0 ? 'pengeluaran Lain-lain' : 'Pemasukan Lain'} dan bisa diubah nanti.</Txt>
              <Field label="Keterangan"><Input value={title} onChangeText={setTitle} placeholder="Penyesuaian saldo" maxLength={80} /></Field>
              <Button title="Catat selisih" icon="checkmark" loading={busy} onPress={save} />
            </View>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}
