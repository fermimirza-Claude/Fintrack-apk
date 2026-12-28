import React, { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useApp, useData } from '../state/AppContext';
import NotifListener from '../../modules/notif-listener';
import { Button, Card, IconButton, Input, Row, Txt } from '../ui/components';
import type { Favorite } from '../db/repo';
import { formatRupiah, shortAmount } from '../domain/money';
import { relativeDayLabel, todayJakarta } from '../domain/dates';
import { planQuick, saveFavorite, saveQuick, type QuickPlan } from '../services/quickEntry';
import { radius, space } from '../ui/theme';

const EMPTY: QuickPlan = { items: [], error: null };

/** "kopi 25rb" -> preview -> saved. The preview is always shown, so nothing is recorded unseen. */
export function QuickEntry() {
  const nav = useNavigation<any>();
  const { repo, colors: c, dataVersion, notifyDataChanged, settings, voiceDraft, setVoiceDraft } = useApp();
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<QuickPlan>(EMPTY);
  const [planned, setPlanned] = useState('');
  const [saved, setSaved] = useState<{ ids: string[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [spoken, setSpoken] = useState(false);

  useEffect(() => {
    if (voiceDraft === null) return;
    setText(voiceDraft); setSaved(null); setSpoken(true);
    setVoiceDraft(null);
  }, [voiceDraft, setVoiceDraft]);
  const listen = () => { NotifListener?.startVoice().catch((e: any) => Alert.alert('Suara tidak tersedia', e?.message ?? String(e))); };
  const favorites = useData((r) => r.favorites()).data ?? [];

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
      setText(''); setPlan(EMPTY); setPlanned(''); setSpoken(false);
      notifyDataChanged();
    } catch (e: any) { Alert.alert('Gagal mencatat', e?.message ?? String(e)); } finally { setBusy(false); }
  };
  const tapFavorite = async (f: Favorite) => {
    if (busy) return;
    setBusy(true);
    try {
      const id = await saveFavorite(repo, f);
      setSaved({ ids: [id], label: `${f.title} ${formatRupiah(f.amount)}` });
      notifyDataChanged();
    } catch (e: any) { Alert.alert('Gagal mencatat', e?.message ?? String(e)); } finally { setBusy(false); }
  };
  const hide = (f: Favorite) =>
    Alert.alert(`Sembunyikan “${f.title} ${shortAmount(f.amount)}”?`, 'Tombolnya tidak muncul lagi. Transaksi yang sudah tercatat tidak berubah.', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Sembunyikan', onPress: async () => { await repo.hideFavorite(f.key); notifyDataChanged(); } },
    ]);
  const undo = async () => {
    for (const id of saved?.ids ?? []) await repo.deleteTransaction(id);
    setSaved(null);
    notifyDataChanged();
  };

  return (
    <Card>
      {spoken && text ? <Txt v="small" style={{ marginBottom: 6 }}>Yang terdengar. Cek angkanya, lalu ketuk Catat.</Txt> : null}
      <Row>
        <View style={{ flex: 1 }}>
          <Input value={text} onChangeText={(t) => { setText(t); if (t) setSaved(null); else setSpoken(false); }} placeholder="Catat cepat: kopi 25rb, parkir 2rb" accessibilityLabel="Catat cepat" multiline maxLength={400} />
        </View>
        {NotifListener ? <IconButton icon="mic" label={spoken && text ? 'Ulangi dengan suara' : 'Catat pakai suara'} onPress={listen} color="#FFFFFF" bg={c.accent} /> : null}
        {NotifListener ? <IconButton icon="receipt-outline" label="Foto struk" onPress={() => nav.navigate('TxForm', { type: 'expense', scan: true })} color={c.primary} bg={c.primarySoft} /> : null}
      </Row>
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
          {plan.items.length > 1 && plan.items.every((i) => i.input.type === 'expense' || i.input.title.startsWith('Patungan ')) ? <Row style={{ justifyContent: 'space-between', marginBottom: space.sm }}><Txt v="small">Total</Txt><Txt v="smallStrong">{formatRupiah(plan.items.reduce((s, i) => s + i.input.amount, 0))}</Txt></Row> : null}
          {plan.items.length ? <Button title={plan.items.length > 1 ? `Catat ${plan.items.length} transaksi` : 'Catat'} icon="checkmark" loading={busy} onPress={save} /> : null}
        </View>
      ) : null}
      {favorites.length && !text ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md }}>
          {favorites.map((f) => (
            <Pressable key={f.key} onPress={() => tapFavorite(f)} onLongPress={() => hide(f)} disabled={busy} accessibilityRole="button"
              accessibilityLabel={`Catat ${f.title} ${formatRupiah(f.amount)}`} accessibilityHint="Tekan lama untuk menyembunyikan"
              style={({ pressed }) => ({ backgroundColor: c.primarySoft, borderRadius: radius.pill, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', opacity: pressed ? 0.6 : 1, maxWidth: '100%' })}>
              <Txt v="smallStrong" color={c.primary} numberOfLines={1}>{f.title} {shortAmount(f.amount)}</Txt>
            </Pressable>
          ))}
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
