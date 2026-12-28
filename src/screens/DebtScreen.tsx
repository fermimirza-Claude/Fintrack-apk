import React, { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useApp, useData } from '../state/AppContext';
import { Button, Card, EmptyState, ErrorBox, Field, IconBadge, InfoNote, Input, Loading, Row, Screen, SectionHeader, Segmented, SelectField, SelectSheet, Sheet, Txt, TxRow } from '../ui/components';
import { formatAmountTyping, formatRupiah, parseRupiahInput } from '../domain/money';
import { nowTimeJakarta, relativeDayLabel, todayJakarta } from '../domain/dates';
import { splitShares, type DebtKind } from '../domain/debt';
import { guessWordCategoryId } from '../domain/notifParser';
import type { DebtPerson } from '../domain/types';
import { debtInput, forgiveDebt, parseNames, splitInputs } from '../services/debts';
import { usualAccount } from '../services/quickEntry';
import type { RootScreen } from '../navigation/types';
import { space } from '../ui/theme';

type Mode = 'lend' | 'borrow' | 'split';
interface FormState { mode: Mode | 'pay'; people: string; title: string; amount: string; accountId: string | null; person: DebtPerson | null }

export function DebtScreen({ navigation }: RootScreen<'Debts'>) {
  const { repo, colors: c, settings, notifyDataChanged } = useApp();
  const data = useData(async (r) => ({ people: await r.debtPeople(), accounts: await r.listAccounts(false) }));
  const [form, setForm] = useState<FormState | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const history = useData(async (r) => (detail ? r.debtHistory(detail) : []), [detail]);
  const [pickAcc, setPickAcc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const people = data.data?.people ?? [];
  const open = people.filter((p) => p.net !== 0);
  const settled = people.filter((p) => p.net === 0);
  const owed = open.filter((p) => p.net > 0).reduce((s, p) => s + p.net, 0);
  const owing = open.filter((p) => p.net < 0).reduce((s, p) => s - p.net, 0);
  const current = people.find((p) => p.person === detail) ?? null;
  const account = data.data?.accounts.find((a) => a.id === form?.accountId);
  const set = (patch: Partial<FormState>) => { setForm((f) => (f ? { ...f, ...patch } : f)); setError(null); };

  const start = async (mode: FormState['mode'], person: DebtPerson | null = null) => {
    const usual = await usualAccount(repo);
    setError(null);
    setDetail(null);
    setForm({ mode, people: person?.person ?? '', title: '', amount: person ? formatAmountTyping(String(Math.abs(person.net))) : '', accountId: usual?.id ?? null, person });
  };

  const amount = form ? parseRupiahInput(form.amount) ?? 0 : 0;
  const names = form ? parseNames(form.people) : [];
  const save = async () => {
    if (!form) return;
    if (!names.length) return setError(form.mode === 'split' ? 'Tulis nama yang ikut patungan.' : 'Tulis nama orangnya.');
    if (amount <= 0) return setError('Masukkan nominal lebih dari Rp0.');
    if (!form.accountId) return setError('Pilih akun.');
    if (form.mode !== 'split' && names.length > 1) return setError('Satu catatan untuk satu orang. Untuk beberapa orang, pakai Patungan.');
    setBusy(true);
    try {
      const when = { date: todayJakarta(), time: nowTimeJakarta() };
      if (form.mode === 'split') {
        const title = form.title.trim() || 'Patungan';
        const cats = await repo.listCategories('expense');
        const known = [await repo.lastCategoryFor(title), guessWordCategoryId(title, false), 'cat_other_exp'];
        const categoryId = known.find((id) => id && cats.some((x) => x.id === id)) ?? cats[0]?.id;
        if (!categoryId) throw new Error('Belum ada kategori pengeluaran.');
        await repo.createTransactions(splitInputs({ title, total: amount, people: names, accountId: form.accountId, categoryId, ...when, cash: account?.type === 'cash' }));
      } else {
        const kind: DebtKind = form.mode === 'pay' ? (form.person!.net > 0 ? 'repaid' : 'repay') : form.mode;
        await repo.createTransaction(debtInput({ kind, person: form.person?.person ?? names[0], amount, accountId: form.accountId, ...when, note: form.title.trim() }));
      }
      setForm(null);
      notifyDataChanged();
    } catch (e: any) { setError(e?.message ?? String(e)); } finally { setBusy(false); }
  };

  const forgive = (p: DebtPerson) => Alert.alert(p.net > 0 ? `Ikhlaskan ${formatRupiah(p.net)}?` : 'Anggap lunas?',
    p.net > 0 ? `Sisa utang ${p.person} dicatat sebagai pengeluaran Lain-lain.` : `Sisa utang Anda ke ${p.person} dicatat sebagai pemasukan, karena tidak perlu dibayar lagi.`, [
      { text: 'Batal', style: 'cancel' },
      { text: p.net > 0 ? 'Ikhlaskan' : 'Anggap lunas', onPress: async () => {
        try { await forgiveDebt(repo, p.person); setDetail(null); notifyDataChanged(); } catch (e: any) { Alert.alert('Gagal', e?.message ?? String(e)); }
      } },
    ]);

  const PersonCard = ({ p }: { p: DebtPerson }) => (
    <Pressable onPress={() => setDetail(p.person)} accessibilityRole="button" accessibilityLabel={`Rincian ${p.person}`}>
      <Card style={{ opacity: p.net ? 1 : 0.65 }}>
        <Row>
          <IconBadge icon={p.net ? 'person-outline' : 'checkmark-circle-outline'} color={p.net > 0 ? c.income : p.net < 0 ? c.expense : c.textMuted} />
          <View style={{ flex: 1 }}>
            <Txt v="bodyStrong" numberOfLines={1}>{p.person}</Txt>
            <Txt v="small">{p.net > 0 ? 'Berutang ke Anda' : p.net < 0 ? 'Anda berutang' : 'Lunas'} · {relativeDayLabel(p.lastDate, settings.dateFormat)}</Txt>
          </View>
          {p.net ? <Txt v="bodyStrong" color={p.net > 0 ? c.income : c.expense}>{formatRupiah(Math.abs(p.net))}</Txt> : null}
        </Row>
      </Card>
    </Pressable>
  );

  const share = form?.mode === 'split' && names.length && amount > 0 ? splitShares(amount, names.length) : null;
  const titleOf = !form ? '' : form.mode === 'pay' ? (form.person!.net > 0 ? `${form.person!.person} bayar` : `Bayar ke ${form.person!.person}`) : 'Catat utang atau patungan';
  return (
    <Screen>
      {data.error ? <ErrorBox message={data.error} onRetry={data.reload} /> : null}
      {!data.data ? <Loading /> : (
        <>
          <Row gap={space.sm} style={{ alignItems: 'stretch' }}>
            <Card style={{ flex: 1 }}><Txt v="small">Orang berutang ke Anda</Txt><Txt v="h3" color={c.income}>{formatRupiah(owed)}</Txt></Card>
            <Card style={{ flex: 1 }}><Txt v="small">Anda berutang</Txt><Txt v="h3" color={owing ? c.expense : c.text}>{formatRupiah(owing)}</Txt></Card>
          </Row>
          <Button title="Catat utang atau patungan" icon="add" onPress={() => start('lend')} style={{ marginBottom: space.md }} />
          {!people.length ? (
            <Card><EmptyState icon="people-outline" title="Belum ada utang" message="Bisa juga dari Catat cepat atau suara: “Budi pinjam 200 ribu”, “Budi bayar utang 50 ribu”, atau “makan 300 ribu patungan sama Budi dan Ani”." /></Card>
          ) : null}
          {open.map((p) => <PersonCard key={p.person} p={p} />)}
          {settled.length ? <SectionHeader title="Sudah lunas" /> : null}
          {settled.map((p) => <PersonCard key={p.person} p={p} />)}
          {people.length ? <InfoNote>Uang yang dipinjamkan tidak dihitung sebagai pengeluaran, dan pembayaran kembali bukan pemasukan.</InfoNote> : null}
        </>
      )}

      <Sheet visible={!!current} onClose={() => setDetail(null)} title={current?.person}>
        {current ? (
          <>
            <Txt v="small">{current.net > 0 ? 'Sisa utangnya ke Anda' : current.net < 0 ? 'Sisa utang Anda' : 'Sudah lunas'}</Txt>
            <Txt v="h1" color={current.net > 0 ? c.income : current.net < 0 ? c.expense : c.text} style={{ marginBottom: space.md }}>{formatRupiah(Math.abs(current.net))}</Txt>
            {current.net ? (
              <Row style={{ marginBottom: space.md }}>
                <Button title={current.net > 0 ? 'Terima bayaran' : 'Bayar'} icon="cash-outline" onPress={() => start('pay', current)} style={{ flex: 1 }} small />
                <Button title={current.net > 0 ? 'Ikhlaskan' : 'Anggap lunas'} variant="secondary" onPress={() => forgive(current)} style={{ flex: 1 }} small />
              </Row>
            ) : null}
            {(history.data ?? []).map((t, i, l) => <TxRow key={t.id} tx={t} last={i === l.length - 1} onPress={() => { setDetail(null); navigation.navigate('TxForm', { id: t.id }); }} />)}
          </>
        ) : null}
      </Sheet>

      <Sheet visible={!!form && !pickAcc} onClose={() => setForm(null)} title={titleOf}>
        {form ? (
          <>
            {form.mode !== 'pay' ? (
              <>
                <Segmented value={form.mode} onChange={(m) => set({ mode: m })} style={{ marginBottom: space.md }}
                  options={[{ value: 'lend' as Mode, label: 'Dipinjam orang' }, { value: 'borrow' as Mode, label: 'Saya pinjam' }, { value: 'split' as Mode, label: 'Patungan' }]} />
                <Field label={form.mode === 'split' ? 'Patungan dengan' : 'Nama'} hint={form.mode === 'split' ? 'Pisahkan dengan koma. Anda tidak perlu ditulis' : undefined}>
                  <Input value={form.people} onChangeText={(t) => set({ people: t })} placeholder={form.mode === 'split' ? 'Budi, Ani' : 'Budi'} accessibilityLabel="Nama orang" maxLength={200} />
                </Field>
              </>
            ) : null}
            <Field label={form.mode === 'split' ? 'Total yang Anda bayar' : 'Nominal'}>
              <Input value={form.amount} onChangeText={(t) => set({ amount: formatAmountTyping(t) })} keyboardType="number-pad" placeholder="0" accessibilityLabel="Nominal utang" />
            </Field>
            <Field label={form.mode === 'split' ? 'Untuk apa' : 'Catatan (opsional)'}>
              <Input value={form.title} onChangeText={(t) => set({ title: t })} placeholder={form.mode === 'split' ? 'Makan malam' : ''} accessibilityLabel="Keterangan utang" maxLength={60} />
            </Field>
            <Field label={form.mode === 'borrow' || (form.mode === 'pay' && form.person!.net > 0) ? 'Uangnya masuk ke' : 'Dibayar dari'}>
              <SelectField value={account?.name} placeholder="Pilih akun" onPress={() => setPickAcc(true)} icon="wallet-outline" iconColor={account?.color} />
            </Field>
            {share ? <InfoNote icon="people-outline">{`Bagian Anda ${formatRupiah(share.mine)} masuk pengeluaran. ${names.join(', ')} masing-masing berutang ${formatRupiah(share.each)}.`}</InfoNote> : null}
            {form.mode === 'pay' && amount > Math.abs(form.person!.net) ? <InfoNote>{`Lebih ${formatRupiah(amount - Math.abs(form.person!.net))} dari sisa utangnya. Kelebihannya tercatat sebagai utang ke arah sebaliknya.`}</InfoNote> : null}
            {error ? <Txt v="small" color={c.expense} style={{ marginBottom: space.sm }}>{error}</Txt> : null}
            <Button title="Simpan" icon="checkmark" onPress={save} loading={busy} />
          </>
        ) : null}
      </Sheet>
      <SelectSheet visible={pickAcc} onClose={() => setPickAcc(false)} title="Pilih akun" value={form?.accountId}
        options={(data.data?.accounts ?? []).map((a) => ({ value: a.id, label: a.name, icon: 'wallet-outline', color: a.color }))} onSelect={(v) => set({ accountId: v })} />
    </Screen>
  );
}
