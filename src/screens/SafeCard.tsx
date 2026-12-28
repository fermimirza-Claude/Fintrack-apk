import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../state/AppContext';
import { Button, Card, Field, InfoNote, Input, Row, Sheet, Txt } from '../ui/components';
import { formatAmountTyping, formatRupiah, parseRupiahInput } from '../domain/money';
import { formatDate } from '../domain/dates';
import type { SafeToSpend } from '../domain/goals';
import { LIMIT_KEY } from '../services/safe';
import { space } from '../ui/theme';

/** One number that answers "may I still buy this today?", with the calculation behind a tap. */
export function SafeCard({ s }: { s: SafeToSpend }) {
  const nav = useNavigation<any>();
  const { repo, colors: c, notifyDataChanged } = useApp();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState('');

  if (s.money <= 0) {
    return (
      <Card onPress={() => nav.navigate('Accounts')}>
        <Txt v="small">Aman dibelanjakan hari ini</Txt>
        <Txt v="bodyStrong" style={{ marginTop: 4 }}>Isi saldo akun Anda dulu</Txt>
        <Txt v="small">Angka ini dihitung dari uang yang ada di dompet, bank, dan e-wallet.</Txt>
      </Card>
    );
  }
  const show = () => { setLimit(s.limit ? formatAmountTyping(String(s.limit)) : ''); setOpen(true); };
  const saveLimit = async (v: number | null) => {
    if (v) await repo.setSetting(LIMIT_KEY, String(v)); else await repo.deleteSetting(LIMIT_KEY);
    setOpen(false);
    notifyDataChanged();
  };
  const tone = s.left > 0 ? c.income : s.free < 0 ? c.expense : c.warning;
  const note = s.free < 0 ? `Kurang ${formatRupiah(-s.free)} sampai ${formatDate(s.until)}`
    : s.left > 0 ? (s.spentToday ? `Sudah keluar ${formatRupiah(s.spentToday)} hari ini` : `Berlaku tiap hari sampai ${formatDate(s.until)}`)
      : `Jatah hari ini habis${s.next ? `. Besok ${formatRupiah(s.next)}` : ''}`;
  const line = (label: string, n: number, minus = true) => (n ? (
    <Row key={label} style={{ justifyContent: 'space-between', paddingVertical: 5 }}>
      <Txt v="body" style={{ flex: 1 }}>{label}</Txt>
      <Txt v="bodyStrong" color={minus ? c.expense : c.text}>{minus ? '−' : ''}{formatRupiah(n)}</Txt>
    </Row>
  ) : null);
  return (
    <>
      <Pressable onPress={show} accessibilityRole="button" accessibilityLabel="Aman dibelanjakan hari ini, ketuk untuk rincian">
        <Card>
          <Row>
            <View style={{ flex: 1 }}>
              <Txt v="small">Aman dibelanjakan hari ini</Txt>
              <Txt v="h1" color={tone} style={{ marginTop: 2 }}>{formatRupiah(s.left)}</Txt>
              <Txt v="small" style={{ marginTop: 2 }}>{note}</Txt>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
          </Row>
        </Card>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Hitungannya">
        {line('Uang di dompet, bank, e-wallet', s.money, false)}
        {line('Tagihan kartu kredit', s.cardDebt)}
        {line(`Tagihan terjadwal sampai ${formatDate(s.until)}`, s.bills)}
        {line('Transfer terjadwal ke tabungan', s.moves)}
        {line('Sudah disisihkan untuk target', s.goalSaved)}
        {line('Perlu disisihkan bulan ini', s.goalDue)}
        <View style={{ borderTopWidth: 1, borderTopColor: c.border, marginVertical: space.sm }} />
        {s.limited ? <Txt v="small">Dibatasi batas belanja bulanan: {formatRupiah(s.limit ?? 0)}, terpakai {formatRupiah(s.spentMonth)}{s.bills ? ` dan ${formatRupiah(s.bills)} untuk tagihan` : ''}.</Txt> : null}
        <Row style={{ justifyContent: 'space-between', paddingVertical: 5 }}>
          <Txt v="body">Bebas dipakai</Txt><Txt v="bodyStrong" color={s.free < 0 ? c.expense : c.text}>{formatRupiah(s.free)}</Txt>
        </Row>
        <Row style={{ justifyContent: 'space-between', paddingVertical: 5 }}>
          <Txt v="body">Per hari, {s.daysLeft} hari lagi</Txt><Txt v="bodyStrong">{formatRupiah(s.perDay)}</Txt>
        </Row>
        <InfoNote>Akun jenis Tabungan dan gaji yang belum masuk tidak dihitung. Angka per hari dibulatkan ke bawah ke ribuan.</InfoNote>
        <Field label="Batas belanja per bulan (opsional)" hint="Berguna bila tidak semua uang di rekening boleh dipakai">
          <Input value={limit} onChangeText={(t) => setLimit(formatAmountTyping(t))} keyboardType="number-pad" placeholder="Tanpa batas" accessibilityLabel="Batas belanja per bulan" />
        </Field>
        <Button title="Simpan" icon="checkmark" onPress={() => saveLimit(parseRupiahInput(limit) || null)} />
      </Sheet>
    </>
  );
}
