import React, { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useApp, useData } from '../state/AppContext';
import { Button, Card, EmptyState, ErrorBox, Field, IconBadge, InfoNote, Input, Loading, Pill, ProgressBar, Row, Screen, SelectField, SelectSheet, Sheet, SwitchRow, Txt } from '../ui/components';
import { DateField } from '../ui/DateField';
import { formatAmountTyping, formatPercent, formatRupiah, parseRupiahInput } from '../domain/money';
import { addMonths, formatDate, todayJakarta } from '../domain/dates';
import { loadGoals, type GoalView } from '../services/safe';
import { space } from '../ui/theme';

interface FormState { id?: string; name: string; target: string; dated: boolean; date: string; accountId: string | null }

export function GoalsScreen() {
  const { repo, colors: c, settings, notifyDataChanged } = useApp();
  const data = useData(async (r) => ({ goals: await loadGoals(r), accounts: await r.listAccounts(false) }));
  const [form, setForm] = useState<FormState | null>(null);
  const [pickAcc, setPickAcc] = useState(false);
  const [moving, setMoving] = useState<{ goal: GoalView; out: boolean } | null>(null);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const goals = data.data?.goals ?? [];
  const set = (patch: Partial<FormState>) => { setForm((f) => (f ? { ...f, ...patch } : f)); setError(null); };
  const edit = (g?: GoalView) => {
    setError(null);
    setForm(g ? { id: g.id, name: g.name, target: formatAmountTyping(String(g.target)), dated: !!g.targetDate, date: g.targetDate ?? addMonths(todayJakarta(), 6), accountId: g.accountId }
      : { name: '', target: '', dated: false, date: addMonths(todayJakarta(), 6), accountId: null });
  };
  const save = async () => {
    if (!form) return;
    try {
      await repo.saveGoal({ id: form.id, name: form.name, target: parseRupiahInput(form.target) ?? 0, targetDate: form.dated ? form.date : null, accountId: form.accountId });
      setForm(null);
      notifyDataChanged();
    } catch (e: any) { setError(e?.message ?? String(e)); }
  };
  const remove = (id: string, name: string) => Alert.alert(`Hapus target “${name}”?`, 'Uang dan transaksi Anda tidak berubah. Yang disisihkan untuk target ini kembali bebas dipakai.', [
    { text: 'Batal', style: 'cancel' },
    { text: 'Hapus', style: 'destructive', onPress: async () => { await repo.deleteGoal(id); setForm(null); notifyDataChanged(); } },
  ]);
  const startMove = (goal: GoalView, out: boolean) => { setError(null); setAmount(!out && goal.dueNow ? formatAmountTyping(String(goal.dueNow)) : ''); setMoving({ goal, out }); };
  const move = async () => {
    if (!moving) return;
    try {
      const n = parseRupiahInput(amount) ?? 0;
      await repo.addGoalEntry(moving.goal.id, moving.out ? -n : n);
      setMoving(null);
      notifyDataChanged();
    } catch (e: any) { setError(e?.message ?? String(e)); }
  };
  const account = data.data?.accounts.find((a) => a.id === form?.accountId);

  return (
    <Screen>
      {data.error ? <ErrorBox message={data.error} onRetry={data.reload} /> : null}
      {!data.data ? <Loading /> : (
        <>
          <Button title="Tambah target" icon="add" onPress={() => edit()} style={{ marginBottom: space.md }} />
          {!goals.length ? <Card><EmptyState icon="flag-outline" title="Belum ada target" message="Misalnya dana darurat, liburan, atau HP baru. FinTrack menghitung berapa yang perlu disisihkan tiap bulan." /></Card> : null}
          {goals.map((g) => (
            <Card key={g.id}>
              <Pressable onPress={() => edit(g)} accessibilityRole="button" accessibilityLabel={`Ubah target ${g.name}`}>
                <Row>
                  <IconBadge icon={g.remaining ? 'flag-outline' : 'trophy-outline'} color={g.remaining ? c.accent : c.income} />
                  <View style={{ flex: 1 }}>
                    <Txt v="bodyStrong" numberOfLines={1}>{g.name}</Txt>
                    <Txt v="small">{formatRupiah(g.saved)} dari {formatRupiah(g.target)}</Txt>
                  </View>
                  {!g.remaining ? <Pill text="Tercapai" color={c.income} bg={c.incomeSoft} /> : g.late ? <Pill text="Lewat tanggal" color={c.warning} bg={c.warningSoft} /> : <Txt v="bodyStrong">{formatPercent(g.percent)}</Txt>}
                </Row>
                <View style={{ marginTop: space.md }}><ProgressBar percent={g.percent} color={g.remaining ? c.accent : c.income} /></View>
                {g.remaining ? (
                  <Txt v="small" style={{ marginTop: 8 }}>
                    {[g.targetDate ? `Target ${formatDate(g.targetDate, settings.dateFormat)}` : null,
                      g.perMonth === null ? null : g.dueNow ? `sisihkan ${formatRupiah(g.dueNow)} lagi bulan ini` : 'bulan ini sudah cukup',
                      g.accountName ? `uangnya di ${g.accountName}` : null].filter(Boolean).join(' · ') || `Kurang ${formatRupiah(g.remaining)}`}
                  </Txt>
                ) : null}
              </Pressable>
              {!g.accountId ? (
                <Row style={{ marginTop: space.md }}>
                  <Button small title="Sisihkan" icon="add" onPress={() => startMove(g, false)} style={{ flex: 1 }} />
                  <Button small title="Ambil" variant="secondary" onPress={() => startMove(g, true)} disabled={!g.saved} style={{ flex: 1 }} />
                </Row>
              ) : null}
            </Card>
          ))}
          {goals.some((g) => !g.accountId) ? <InfoNote>Menyisihkan tidak memindahkan uang di bank. FinTrack hanya menandainya supaya tidak ikut dihitung “aman dibelanjakan”.</InfoNote> : null}
        </>
      )}

      <Sheet visible={!!form && !pickAcc} onClose={() => setForm(null)} title={form?.id ? 'Ubah target' : 'Target baru'}>
        {form ? (
          <>
            <Field label="Nama"><Input value={form.name} onChangeText={(t) => set({ name: t })} placeholder="Dana darurat" accessibilityLabel="Nama target" maxLength={60} /></Field>
            <Field label="Jumlah target"><Input value={form.target} onChangeText={(t) => set({ target: formatAmountTyping(t) })} keyboardType="number-pad" placeholder="10.000.000" accessibilityLabel="Jumlah target" /></Field>
            <SwitchRow label="Ada tanggal target" hint="Untuk menghitung jumlah per bulan" value={form.dated} onChange={(v) => set({ dated: v })} />
            {form.dated ? <Field label="Tercapai sebelum"><DateField value={form.date} onChange={(v) => set({ date: v })} minimumDate={todayJakarta()} /></Field> : null}
            <Field label="Akun khusus (opsional)" hint="Pilih bila uangnya di rekening tersendiri. Progresnya lalu mengikuti saldo akun itu">
              <SelectField value={account?.name ?? 'Tidak ada, sisihkan saja'} placeholder="" onPress={() => setPickAcc(true)} icon="wallet-outline" iconColor={account?.color} />
            </Field>
            {error ? <Txt v="small" color={c.expense} style={{ marginBottom: space.sm }}>{error}</Txt> : null}
            <Button title="Simpan" icon="checkmark" onPress={save} />
            {form.id ? <Button title="Hapus target" variant="ghost" onPress={() => remove(form.id!, form.name)} style={{ marginTop: space.sm }} /> : null}
          </>
        ) : null}
      </Sheet>
      <SelectSheet visible={pickAcc} onClose={() => setPickAcc(false)} title="Akun khusus" value={form?.accountId ?? ''}
        options={[{ value: '', label: 'Tidak ada, sisihkan saja', icon: 'close-circle-outline' }, ...(data.data?.accounts ?? []).filter((a) => a.type !== 'credit_card').map((a) => ({ value: a.id, label: a.name, icon: 'wallet-outline', color: a.color }))]}
        onSelect={(v) => set({ accountId: v || null })} />
      <Sheet visible={!!moving} onClose={() => setMoving(null)} title={moving ? `${moving.out ? 'Ambil dari' : 'Sisihkan untuk'} ${moving.goal.name}` : ''}>
        <Field label="Nominal" error={error}><Input value={amount} onChangeText={(t) => { setAmount(formatAmountTyping(t)); setError(null); }} keyboardType="number-pad" placeholder="0" accessibilityLabel="Nominal target" autoFocus /></Field>
        <Button title="Simpan" icon="checkmark" onPress={move} />
      </Sheet>
    </Screen>
  );
}
