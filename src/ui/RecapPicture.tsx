import React from 'react';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop, Text as T } from 'react-native-svg';
import { formatMonth } from '../domain/dates';
import { formatRupiah } from '../domain/money';
import type { Recap } from '../services/recap';

export const PICTURE = { width: 1080, height: 1920 };
const COLORS = ['#5EE6E0', '#FFB86B', '#A78BFA'];
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** Largest size at which the text still fits; 0.58 is the average width of a bold letter. */
const fit = (s: string, width: number, max: number) => Math.min(max, Math.floor(width / (s.length * 0.58)));

/** 9:16 picture for a story. Amounts only when asked for. */
export const RecapPicture = React.forwardRef(function RecapPicture({ r, amounts, width }: { r: Recap; amounts: boolean; width: number }, ref: any) {
  const big = r.top ? `${r.top.count}x` : String(r.count);
  const what = r.top ? cut(r.top.name, 26) : 'belanja tercatat';
  const facts = [
    r.change === null ? null : r.change === 0 ? 'Belanja sama dengan bulan lalu' : `${Math.abs(r.change)}% lebih ${r.change < 0 ? 'hemat' : 'banyak'} dari bulan lalu`,
    r.freeDays > 0 ? `${r.freeDays} hari tanpa jajan` : null,
    r.busiest ? `Paling banyak keluar uang hari ${r.busiest}` : null,
    r.auto > 0 ? `${r.auto} dari ${r.count} tercatat otomatis` : `${r.count} belanja tercatat`,
  ].filter((x): x is string => !!x).slice(0, 4);
  return (
    <Svg ref={ref} width={width} height={(width * PICTURE.height) / PICTURE.width} viewBox={`0 0 ${PICTURE.width} ${PICTURE.height}`}>
      <Defs>
        <LinearGradient id="recapBg" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#0B1F3A" /><Stop offset="1" stopColor="#0E5C6B" /></LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={1080} height={1920} fill="url(#recapBg)" />
      <Circle cx={980} cy={170} r={260} fill="#5EE6E0" opacity={0.1} />
      <Circle cx={60} cy={1800} r={320} fill="#FFB86B" opacity={0.08} />
      <T x={90} y={250} fontSize={44} fill="#9FD8DC">{r.partial ? 'Rekap sementara' : 'Rekap bulan'}</T>
      <T x={90} y={335} fontSize={76} fontWeight="700" fill="#FFFFFF">{formatMonth(r.month, true)}</T>
      <T x={90} y={620} fontSize={260} fontWeight="700" fill="#5EE6E0">{big}</T>
      <T x={90} y={730} fontSize={fit(what, 900, 80)} fontWeight="700" fill="#FFFFFF">{what}</T>
      {amounts ? <T x={90} y={815} fontSize={46} fill="#9FD8DC">{`Total keluar ${formatRupiah(r.total)}`}</T> : null}
      {r.categories.map((k, i) => (
        <React.Fragment key={k.name}>
          <T x={90} y={945 + i * 125} fontSize={42} fill="#FFFFFF">{cut(k.name, amounts ? 22 : 30)}</T>
          <T x={990} y={945 + i * 125} fontSize={42} fontWeight="700" fill="#FFFFFF" textAnchor="end">{amounts ? `${formatRupiah(k.amount)} · ${k.percent}%` : `${k.percent}%`}</T>
          <Rect x={90} y={968 + i * 125} width={900} height={22} rx={11} fill="#FFFFFF" opacity={0.12} />
          <Rect x={90} y={968 + i * 125} width={Math.max(22, k.percent * 9)} height={22} rx={11} fill={COLORS[i]} />
        </React.Fragment>
      ))}
      {facts.map((f, i) => (
        <React.Fragment key={f}>
          <Circle cx={104} cy={1376 + i * 82} r={12} fill="#5EE6E0" />
          <T x={142} y={1391 + i * 82} fontSize={44} fill="#FFFFFF">{f}</T>
        </React.Fragment>
      ))}
      <T x={90} y={1790} fontSize={52} fontWeight="700" fill="#FFFFFF">FinTrack</T>
      <T x={990} y={1788} fontSize={36} fill="#9FD8DC" textAnchor="end">Pengeluaran tercatat sendiri</T>
    </Svg>
  );
});
