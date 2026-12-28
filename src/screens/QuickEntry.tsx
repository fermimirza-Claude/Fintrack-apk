import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { Button, Card, Input, Row, Txt } from '../ui/components';
import { formatRupiah } from '../domain/money';
import { relativeDayLabel, todayJakarta } from '../domain/dates';
import { planQuick, saveQuick, type QuickPlan } from '../services/quickEntry';
import { space } from '../ui/theme';

const EMPTY: QuickPlan = { items: [], error: null };

/** "kopi 25rb" -> preview -> saved. The preview is always shown, so nothing is recorded unseen. */
export function QuickEntry() {
  const { repo, colors: c, dataVersion, notifyDataChanged, settings } = useApp();
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<QuickPlan>(EMPTY);
  const [planned, setPlanned] = useState('');
  const [saved, setSaved] = useState<{ ids: string[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      planQuick(repo, text).then((p) => { if (live) { setPlan(p); setPlanned(text); } }).catch((e: any) => { if (live) setPlan({ items: [], error: e?.message ?? String(e) }); });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [repo, text, dataVersion]);

  const fresh = planned === text; // never save a preview of older text
  const save = async () => {
    setBusy(true);
    try {
      const ids = await saveQuick(repo, plan.items);
      setSaved({ ids, label: plan.items.map((i) => `${i.input.title} ${formatRupiah(i.input.amount)}`).join(', ') });
      setText(''); setPlan(EMPTY); setPlanned('');
      notifyDataChanged();
    } catch (e: any) { Alert.alert('Gagal mencatat', e?.message ?? String(e)); } finally { setBusy(false); }
  };
  const undo = async () => {
    for (const id of saved?.ids ?? []) await repo.deleteTransaction(id);
    setSaved(null);
    notifyDataChanged();
  };

  return (
    <Card>
      <Input value={text} onChangeText={(t) => { setText(t); if (t) setSaved(null); }} placeholder="Catat cepat: kopi 25rb, parkir 2rb" accessibilityLabel="Catat cepat" multiline maxLength={400} />
      {text.trim() && fresh ? (
        <View style={{ marginTop: space.md }}>
          {plan.error ? <Txt v="small">{plan.error}</Txt> : null}
          {plan.items.map((i, n) => (
            <View key={n} style={{ marginBottom: space.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt v="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>{i.input.title}</Txt>
                <Txt v="bodyStrong" color={i.input.type === 'income' ? c.income : i.input.type === 'expense' ? c.expense : c.accent}>{formatRupiah(i.input.amount)}</Txt>
              </Row>
              <Txt v="small">{[i.categoryName, i.toAccountName ? `${i.accountName} → ${i.toAccountName}` : i.accountName, i.input.date === todayJakarta() ? null : relativeDayLabel(i.input.date, settings.dateFormat)].filter(Boolean).join(' · ')}</Txt>
              {i.similar ? <Txt v="small" color={c.warning}>Mungkin sudah tercatat: {i.similar}</Txt> : null}
            </View>
          ))}
          {plan.items.length ? <Button title={plan.items.length > 1 ? `Catat ${plan.items.length} transaksi` : 'Catat'} icon="checkmark" loading={busy} onPress={save} /> : null}
        </View>
      ) : null}
      {saved && !text ? (
        <Row style={{ marginTop: space.sm, justifyContent: 'space-between' }}>
          <Txt v="small" numberOfLines={2} style={{ flex: 1 }}>Tercatat: {saved.label}</Txt>
          <Button small title="Batalkan" variant="ghost" onPress={undo} />
        </Row>
      ) : null}
    </Card>
  );
}
