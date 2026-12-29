import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../state/AppContext';
import { Card, Row, Screen, Txt } from '../ui/components';
import { NEVER_READS, PRIVACY, PRIVACY_DATE, READS } from '../domain/privacy';
import { space } from '../ui/theme';

export function ReadsAndNot() {
  const { colors: c } = useApp();
  const line = (ok: boolean) => (t: string) => (
    <Row key={t} style={{ alignItems: 'flex-start', marginTop: 6 }}>
      <Ionicons name={ok ? 'checkmark-circle' : 'close-circle'} size={18} color={ok ? c.accent : c.expense} />
      <Txt v="small" color={c.text} style={{ flex: 1 }}>{t}</Txt>
    </Row>
  );
  return (
    <Card>
      <Txt v="bodyStrong">Yang dibaca</Txt>
      {READS.map(line(true))}
      <Txt v="bodyStrong" style={{ marginTop: space.md }}>Yang tidak</Txt>
      {NEVER_READS.map(line(false))}
    </Card>
  );
}

export function PrivacyText() {
  return (
    <View>
      <Txt v="small" style={{ marginBottom: space.md }}>Berlaku sejak {PRIVACY_DATE}</Txt>
      {PRIVACY.map((p) => (
        <View key={p.title} style={{ marginBottom: space.md }}><Txt v="bodyStrong">{p.title}</Txt><Txt v="body">{p.text}</Txt></View>
      ))}
    </View>
  );
}

export function PrivacyScreen() {
  return <Screen><ReadsAndNot /><Card><PrivacyText /></Card></Screen>;
}
