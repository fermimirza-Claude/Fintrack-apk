import React, { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useApp, useData } from '../state/AppContext';
import { Button, Card, EmptyState, ErrorBox, IconButton, InfoNote, Loading, Row, Screen, SwitchRow, Txt } from '../ui/components';
import { PICTURE, RecapPicture } from '../ui/RecapPicture';
import { cycleMonth, formatDate, formatMonth, shiftMonth, todayJakarta } from '../domain/dates';
import { loadRecap, markRecapSeen, MIN_RECAP_TX } from '../services/recap';
import { shareImage } from '../services/files';
import type { RootScreen } from '../navigation/types';
import { radius, space } from '../ui/theme';

export function RecapScreen({ route }: RootScreen<'Recap'>) {
  const { repo, settings, notifyDataChanged } = useApp();
  const now = cycleMonth(todayJakarta());
  const [month, setMonth] = useState(route.params?.month ?? now);
  const [amounts, setAmounts] = useState(false);
  const [busy, setBusy] = useState(false);
  const picture = useRef<any>(null);
  const data = useData((r) => loadRecap(r, month), [month]);
  const r = data.data;
  useEffect(() => { markRecapSeen(repo, month).then(notifyDataChanged).catch(() => undefined); }, [repo, month, notifyDataChanged]);

  const share = async () => {
    setBusy(true);
    try {
      const png = await new Promise<string>((done, fail) => {
        const timer = setTimeout(() => fail(new Error('Gambar tidak bisa dibuat. Coba lagi.')), 10_000);
        picture.current.toDataURL((b: string) => { clearTimeout(timer); done(b); }, PICTURE);
      });
      await shareImage(`fintrack_rekap_${month}.png`, png);
    } catch (e: any) { Alert.alert('Gagal membagikan', e?.message ?? String(e)); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
        <IconButton icon="chevron-back" label="Bulan sebelumnya" onPress={() => setMonth(shiftMonth(month, -1))} />
        <View style={{ alignItems: 'center' }}>
          <Txt v="h3">{formatMonth(month, true)}</Txt>
          {r && (settings.monthStartDay > 1 || r.partial) ? <Txt v="tiny">{formatDate(r.from)} – {formatDate(r.to)}</Txt> : null}
        </View>
        <IconButton icon="chevron-forward" label="Bulan berikutnya" onPress={month < now ? () => setMonth(shiftMonth(month, 1)) : undefined} />
      </Row>
      {data.error ? <ErrorBox message={data.error} onRetry={data.reload} /> : null}
      {!r || r.month !== month ? <Loading /> : r.count < MIN_RECAP_TX ? (
        <Card><EmptyState icon="images-outline" title="Belum cukup catatan" message={`Rekap dibuat dari minimal ${MIN_RECAP_TX} pengeluaran di bulan ini.`} /></Card>
      ) : (
        <>
          <View style={{ alignItems: 'center', marginBottom: space.md }}>
            <View style={{ borderRadius: radius.lg, overflow: 'hidden' }}><RecapPicture ref={picture} r={r} amounts={amounts} width={250} /></View>
          </View>
          <Card><SwitchRow label="Tampilkan nominal" hint="Mati berarti hanya jumlah kali dan persen" value={amounts} onChange={setAmounts} /></Card>
          <Button title="Bagikan gambar" icon="share-social-outline" onPress={share} loading={busy} style={{ marginBottom: space.md }} />
          <InfoNote>Nama orang, transfer, dan utang tidak ditampilkan. Tetap cek gambarnya sebelum dibagikan.</InfoNote>
        </>
      )}
    </Screen>
  );
}
