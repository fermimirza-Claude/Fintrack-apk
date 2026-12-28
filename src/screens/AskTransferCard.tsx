import React, { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useApp, useData } from '../state/AppContext';
import { Button, Card, Input, Row, Txt } from '../ui/components';
import { formatRupiah } from '../domain/money';
import { jakartaDateTime, relativeDayLabel } from '../domain/dates';
import { answerTransfer, openQuestions } from '../services/transfers';
import { hasNotificationPermission, requestNotificationPermission } from '../services/notifications';
import { radius, space } from '../ui/theme';

/** Outgoing transfers that were recorded without a purpose, asked one at a time. */
export function AskTransferCard() {
  const { repo, colors: c, settings, notifyDataChanged } = useApp();
  const list = useData((r) => openQuestions(r)).data ?? [];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [allowed, setAllowed] = useState(true);
  const q = list[0];
  useEffect(() => { setText(''); }, [q?.capture.id]);
  useEffect(() => { if (q) hasNotificationPermission().then(setAllowed).catch(() => undefined); }, [q?.capture.id]);
  if (!q) return null;

  const answer = async (a: string) => {
    setBusy(true);
    try { await answerTransfer(repo, q.capture, a); notifyDataChanged(); } catch (e: any) { Alert.alert('Gagal', e?.message ?? String(e)); } finally { setBusy(false); }
  };
  const t = jakartaDateTime(q.capture.postedAt);
  return (
    <Card>
      <Txt v="bodyStrong">Transfer {formatRupiah(q.capture.amount)}{q.who ? ` ke ${q.who}` : ''}, untuk apa?</Txt>
      <Txt v="small" style={{ marginBottom: space.sm }}>{q.capture.appLabel} · {relativeDayLabel(t.date, settings.dateFormat)} {t.time}{list.length > 1 ? ` · ${list.length - 1} lagi` : ''}</Txt>
      {q.quick.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm }}>
          {q.quick.map((a) => (
            <Pressable key={a} onPress={() => answer(a)} disabled={busy} accessibilityRole="button" accessibilityLabel={`Untuk ${a}`}
              style={({ pressed }) => ({ backgroundColor: c.primarySoft, borderRadius: radius.pill, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Txt v="smallStrong" color={c.primary} numberOfLines={1}>{a}</Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Input value={text} onChangeText={setText} placeholder="Contoh: sayur" accessibilityLabel="Tujuan transfer" maxLength={60} onSubmitEditing={() => text.trim() && answer(text)} />
      <Row style={{ marginTop: space.sm }}>
        <Button small title="Simpan" icon="checkmark" onPress={() => answer(text)} disabled={!text.trim()} loading={busy} style={{ flex: 1 }} />
        <Button small title="Lewati" variant="secondary" onPress={() => answer('')} disabled={busy} style={{ flex: 1 }} />
      </Row>
      {!allowed ? (
        <Pressable onPress={() => requestNotificationPermission().then(setAllowed)} style={{ marginTop: space.md }} accessibilityRole="button">
          <Txt v="smallStrong" color={c.accent}>Izinkan notifikasi FinTrack supaya bisa bertanya langsung setelah transfer</Txt>
        </Pressable>
      ) : null}
    </Card>
  );
}
