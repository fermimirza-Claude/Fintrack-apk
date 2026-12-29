// Browser smoke test + screenshots. Bundles the REAL app screens with small shims for
// react-native/native modules, runs them in headless Chromium, and backs the database with
// Node's SQLite via the real repository code. Usage: node tests/preview/run.mjs <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/opt/npm-tools/node_modules/');
const esbuild = require('esbuild');
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.resolve(process.argv[2] ?? path.join(here, 'out'));
mkdirSync(out, { recursive: true });

const shim = (f) => path.join(here, f);
const alias = {
  'react-native': shim('rn-shim.tsx'),
  '@react-navigation/native': shim('nav-shim.tsx'),
  '@react-navigation/native-stack': shim('nav-shim.tsx'),
  '@react-navigation/bottom-tabs': shim('nav-shim.tsx'),
};
const misc = ['react-native-svg', '@expo/vector-icons', 'react-native-safe-area-context', 'expo', 'expo-status-bar',
  '@react-native-community/datetimepicker', 'expo-crypto', 'expo-local-authentication', 'expo-notifications',
  'expo-file-system/legacy', 'expo-sharing', 'expo-document-picker', 'expo-image-picker', 'expo-print'];

const plugin = {
  name: 'shims',
  setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => {
      if (alias[a.path]) return { path: alias[a.path] };
      if (misc.includes(a.path)) return { path: shim('misc-shims.tsx') };
      if (a.path.endsWith('/db/expoDb')) return { path: shim('db-bridge.ts') };
      return undefined;
    });
  },
};

const build = await esbuild.build({
  entryPoints: [path.join(root, 'index.ts')], bundle: true, write: false, format: 'iife', jsx: 'automatic',
  nodePaths: ['/opt/npm-tools/node_modules'], plugins: [plugin], define: { 'process.env.NODE_ENV': '"development"' },
  logLevel: 'error', loader: { '.tsx': 'tsx', '.ts': 'ts' },
});
const js = build.outputFiles[0].text;
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#F4F6FA;-webkit-font-smoothing:antialiased}#root{height:100%;display:flex;flex-direction:column}*::-webkit-scrollbar{display:none}</style>
</head><body><div id="root"></div><script>${js.replace(/<\/script>/g, '<\\/script>')}</script></body></html>`;

// --- database in Node
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON');
const dbCall = (op, sql, params) => {
  if (op === 'exec') { db.exec(sql); return null; }
  const st = db.prepare(sql);
  if (op === 'run') { const r = st.run(...params); return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) }; }
  if (op === 'all') return st.all(...params);
  return st.get(...params) ?? null;
};

const browser = await chromium.launch();
const errors = [];
const results = [];

async function session({ width, height, scheme, demo, name, steps, notif }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${name}] console: ${m.text()}`); });
  await page.exposeFunction('dbCall', (op, sql, params) => dbCall(op, sql, params));
  await page.exposeFunction('nodeSha256', (str) => createHash('sha256').update(str).digest('hex'));
  // Freeze time: 23 Oct 2026 10:00 WIB
  await page.addInitScript(({ scheme, notif }) => {
    if (notif) window.__notif = notif;
    const fixed = Date.UTC(2026, 9, 23, 3, 0, 0);
    const RealDate = Date;
    // @ts-ignore
    globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } };
    window.__scheme = scheme;
  }, { scheme, notif });
  await page.goto('about:blank'); // init scripts only run on a navigation
  await page.setContent(html);
  await page.waitForTimeout(900);
  if (demo) {
    // Use the Settings → "Isi data contoh" flow when requested
  }
  for (const s of steps) {
    try { await s(page); } catch (e) { errors.push(`[${name}] step failed: ${e.message}`); }
  }
  await ctx.close();
}

const shot = (file) => async (page) => { await page.waitForTimeout(400); await page.screenshot({ path: path.join(out, file) }); results.push(file); };
const tapText = (t, opts = {}) => async (page) => { await page.getByText(t, { exact: opts.exact ?? true }).first().click(); await page.waitForTimeout(500); };
const tapLabel = (l) => async (page) => { await page.getByLabel(l, { exact: true }).first().click(); await page.waitForTimeout(500); };
const confirmAlert = (btn) => async (page) => {
  await page.evaluate(async (btn) => { const b = (window.__lastAlertButtons || []).find((x) => x.text === btn); if (b?.onPress) await b.onPress(); }, btn);
  await page.waitForTimeout(1200);
};
const scrollMain = (y) => async (page) => {
  await page.evaluate((y) => { const els = [...document.querySelectorAll('[data-scroll="v"]')]; const el = els.sort((a, b) => b.scrollHeight - a.scrollHeight)[0]; if (el) el.scrollTop = y; }, y);
  await page.waitForTimeout(300);
};

// 0) First start: three steps, then back to an empty database for the other flows
await session({
  width: 360, height: 740, scheme: 'light', name: 'welcome', notif: { granted: false, config: null, queue: [] },
  steps: [
    shot('90_mulai.png'), tapText('Mulai'), tapText('BCA'),
    async (page) => { await page.getByLabel('Saldo Dompet').fill('300000'); await page.getByLabel('Saldo BCA').fill('4200000'); await page.waitForTimeout(200); }, shot('91_saldo.png'),
    tapText('Lanjut'), async (page) => { await page.waitForTimeout(500); }, shot('92_izin.png'), scrollMain(600), shot('92b_izin_bawah.png'),
    tapText('Baca kebijakan privasi'), shot('93_privasi.png'), async (page) => { await page.getByLabel('Tutup').last().click(); await page.waitForTimeout(400); },
    async (page) => { await page.evaluate(() => { window.__notif.granted = true; }); }, tapLabel('Kembali'), tapText('Lanjut'), async (page) => { await page.waitForTimeout(500); }, tapText('Lanjut'), async (page) => { await page.waitForTimeout(500); }, shot('94_siap.png'),
    tapText('Buka Dashboard'), async (page) => { await page.waitForTimeout(700); }, shot('95_dashboard_baru.png'),
    async () => { results.push(`welcome=${dbCall('first', "SELECT (SELECT group_concat(name || opening_balance) FROM accounts) || '|' || (SELECT group_concat(label) FROM notif_sources) || '|' || (SELECT group_concat(key || value) FROM app_settings WHERE key LIKE 'onboard%' OR key = 'notif_capture_enabled') AS n", []).n}`); },
  ],
});
db.exec("DELETE FROM notif_sources; DELETE FROM accounts WHERE id <> 'acc_cash'; UPDATE accounts SET opening_balance = 0; DELETE FROM app_settings WHERE key = 'notif_capture_enabled'");

// 1) Empty state on a small Android screen (360×740)
await session({ width: 360, height: 740, scheme: 'light', name: 'empty', steps: [shot('01_dashboard_kosong_360.png')] });

// 1b) Automatic recording: choose an app, grant access, reopen with queued notifications, check one
await session({
  width: 360, height: 740, scheme: 'light', name: 'notif-setup', steps: [
    tapLabel('Pengaturan'), tapText('Catat otomatis dari notifikasi'), shot('30_notif_awal.png'),
    async (page) => { await page.getByRole('switch').first().click(); await page.waitForTimeout(500); }, shot('31_notif_izin.png'),
    tapText('Beri izin'), async (page) => { results.push(`notif_settings_opened=${await page.evaluate(() => !!window.__notif.opened)}`); },
    tapText('Tambah aplikasi'), shot('32_notif_pilih_app.png'), tapText('BCA mobile'), shot('33_notif_akun.png'),
    tapText('Buat akun baru “BCA mobile”'), shot('34_notif_aktif.png'),
    async (page) => { results.push(`notif_config=${JSON.stringify(await page.evaluate(() => window.__notif.config))}`); },
  ],
});
const at = (min) => Date.UTC(2026, 9, 23, 2, min, 0);
await session({
  width: 360, height: 740, scheme: 'light', name: 'notif-use',
  notif: { granted: true, config: null, queue: [
    { id: 'a', packageName: 'x.bca', title: 'Transaksi berhasil', text: 'Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil', postedAt: at(0) },
    { id: 'b', packageName: 'x.bca', title: 'Transaksi', text: 'Pembayaran Rp75.000 ke Toko Maju sedang diproses. Rekening 1234567890', postedAt: at(20) },
    { id: 'c', packageName: 'x.bca', title: 'Transfer masuk', text: 'Transfer masuk Rp500.000 dari ANDI', postedAt: at(30) },
  ] },
  steps: [
    shot('35_dashboard_perlu_dicek.png'), tapText('1 transaksi perlu dicek'), shot('36_notif_perlu_dicek.png'),
    tapText('Ubah'), shot('37_form_cek.png'), tapText('Simpan transaksi'),
    async (page) => { await page.waitForTimeout(800); results.push(`notif_recorded=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE tags = 'otomatis'", []).n}`, `notif_review_left=${dbCall('first', "SELECT COUNT(*) AS n FROM notif_captures WHERE status = 'review'", []).n}`); },
    scrollMain(500), tapText('Diabaikan'), shot('38_notif_riwayat.png'),
    async (page) => { await page.getByPlaceholder('Contoh: Pembayaran QRIS Rp25.000 ke Kopi ABC berhasil').fill('Transfer Rp50.000 ke RINA berhasil'); }, scrollMain(2000), shot('39_notif_coba.png'),
  ],
});
// 1c) Quick entry on the dashboard
await session({
  width: 360, height: 740, scheme: 'light', name: 'quick', steps: [
    shot('40_catat_cepat.png'),
    async (page) => { await page.getByLabel('Catat cepat').fill('nasi goreng 22rb, bensin 100rb bca mobile'); await page.waitForTimeout(700); }, shot('41_catat_cepat_pratinjau.png'),
    tapText('Catat 2 transaksi'), shot('42_catat_cepat_selesai.png'),
    async (page) => { results.push(`quick_saved=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE title IN ('Nasi goreng','Bensin')", []).n}`); },
    tapText('Batalkan'),
    async (page) => { await page.waitForTimeout(500); results.push(`quick_undone=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE title IN ('Nasi goreng','Bensin')", []).n === 0}`); },
  ],
});
// 1d) 1.2.0: panel notes, favourites, balance check, settings
await session({
  width: 360, height: 740, scheme: 'light', name: 'v12',
  notif: { granted: true, config: null, queue: [0, 1, 2].flatMap((d) => [{ id: `p${d}`, packageName: '@quick', title: '', text: d === 2 ? 'kopi 25rb' : 'kopi 25rb, parkir 2rb', postedAt: Date.UTC(2026, 9, 21 + d, 1, 0) }]) },
  steps: [
    async (page) => { await page.waitForTimeout(700); results.push(`panel_recorded=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE tags = 'panel'", []).n}`); },
    shot('43_favorit.png'), async (page) => { await page.getByLabel('Catat Kopi Rp25.000').click(); await page.waitForTimeout(600); }, shot('44_favorit_tercatat.png'),
    async (page) => { results.push(`favorite_saved=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE LOWER(title) = 'kopi'", []).n}`); },
    tapText('Batalkan'), tapLabel('Pengaturan'), scrollMain(300), shot('45_bantu_mencatat.png'),
    async (page) => { await page.getByRole('switch').nth(0).click(); await page.waitForTimeout(400); await page.getByRole('switch').nth(1).click(); await page.waitForTimeout(400);
      results.push(`panel_switches=${await page.evaluate(() => JSON.stringify([window.__notif.panel, window.__notif.summary, window.__notif.snapshot]))}`); },
    scrollMain(-2000), tapText('Akun'), shot('46_akun.png'),
    async (page) => { await page.getByText('Cocokkan saldo').first().click(); await page.waitForTimeout(500); await page.getByLabel('Saldo sebenarnya').fill('50000'); await page.waitForTimeout(300); }, shot('47_cocokkan.png'),
    tapText('Catat selisih'), async (page) => { await page.waitForTimeout(500); results.push(`adjusted=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE tags = 'penyesuaian'", []).n}`); },
  ],
});
// 1e) 1.3.0: dictated text is shown first, saved only after a tap
await session({
  width: 360, height: 740, scheme: 'light', name: 'voice',
  notif: { granted: true, config: null, queue: [], draft: ['tadi aku beli kopi dua puluh lima ribu terus parkir dua ribu sama makan siang tiga puluh lima ribu'] },
  steps: [
    async (page) => { await page.waitForTimeout(900); results.push(`voice_not_saved_yet=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE amount = 35000", []).n === 0}`); },
    shot('48_suara_cek.png'), tapText('Catat 3 transaksi'), shot('49_suara_tercatat.png'),
    async (page) => { results.push(`voice_saved=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE title IN ('Kopi','Parkir','Makan siang') AND amount IN (25000,2000,35000)", []).n}`); },
    tapText('Batalkan'), async (page) => { results.push(`voice_undone=${dbCall('first', "SELECT COUNT(*) AS n FROM transactions WHERE amount = 35000", []).n === 0}`); },
    tapLabel('Catat pakai suara'), async (page) => { results.push(`voice_button=${await page.evaluate(() => !!window.__notif.voice)}`); },
    tapLabel('Pengaturan'), scrollMain(300), shot('50_pengaturan_suara.png'),
  ],
});
// 1f) 1.4.0: safe amount, debts, shared bill, goals, payday, backup, receipt
const one = (sql) => dbCall('first', sql, []);
const fill = (label, v) => async (page) => { await page.getByLabel(label, { exact: true }).last().fill(v); await page.waitForTimeout(300); };
db.exec("DELETE FROM notif_captures; DELETE FROM transactions; DELETE FROM accounts WHERE id <> 'acc_cash'; UPDATE accounts SET opening_balance = 3000000; DELETE FROM app_settings WHERE key = 'last_account_id'");
const ocr = [['INDOMARET', 0, 0], ['21/10/2026 18:22', 0, 1], ['TOTAL', 0, 2], ['53,000', 300, 2], ['TUNAI', 0, 3], ['100,000', 300, 3]].map(([text, left, r]) => ({ text, left, top: r * 40, right: left + 90, bottom: r * 40 + 24 }));
await session({
  width: 360, height: 740, scheme: 'light', name: 'v14', notif: { granted: true, config: null, queue: [], receipt: ocr },
  steps: [
    async (page) => { await page.getByLabel('Catat cepat').fill('makan 300 ribu patungan sama Budi dan Ani, Citra pinjam 150 ribu'); await page.waitForTimeout(700); }, shot('60_patungan_cek.png'),
    tapText('Catat 4 transaksi'), shot('61_aman.png'),
    async (page) => { results.push(`split=${one("SELECT group_concat(type || amount) AS n FROM transactions").n}`, `allowance=${JSON.stringify(await page.evaluate(() => window.__notif.allowance))}`); },
    async (page) => { await page.getByText('Aman dibelanjakan hari ini').first().click(); await page.waitForTimeout(500); }, shot('62_aman_rincian.png'),
    fill('Batas belanja per bulan', '1000000'), tapText('Simpan'),
    async (page) => { results.push(`allowance_limited=${JSON.stringify(await page.evaluate(() => window.__notif.allowance))}`); },
    tapText('Utang & patungan'), shot('63_utang.png'), tapLabel('Rincian Budi'), shot('64_utang_budi.png'), tapText('Terima bayaran'), shot('65_bayar.png'), fill('Nominal utang', '60000'), tapText('Simpan'),
    tapText('Catat utang atau patungan'), tapText('Patungan'), fill('Nama orang', 'Budi, Dewi'), fill('Nominal utang', '90000'), fill('Keterangan utang', 'Bensin'), shot('66_patungan_form.png'), tapText('Simpan'),
    async (page) => { results.push(`debts=${dbCall('all', "SELECT person || ':' || SUM(CASE WHEN t.to_account_id = 'acc_debts' THEN amount ELSE -amount END) AS n FROM debt_entries e JOIN transactions t ON t.id = e.tx_id GROUP BY person", []).map((r) => r.n).join()}`); },
    shot('67_utang_akhir.png'), tapLabel('Rincian Budi'), async (page) => { await page.getByText('Patungan Bensin: Budi').first().click(); await page.waitForTimeout(600); }, shot('68_form_utang.png'),
    tapLabel('Kembali'), tapLabel('Kembali'),
    tapText('Target tabungan'), tapText('Tambah target'), fill('Nama target', 'Liburan'), fill('Jumlah target', '1200000'), async (page) => { await page.getByRole('switch').first().click(); await page.waitForTimeout(300); }, shot('69_target_form.png'), tapText('Simpan'),
    tapText('Sisihkan'), tapText('Simpan'), shot('70_target.png'), async () => { results.push(`goal_saved=${one('SELECT SUM(amount) AS n FROM goal_entries').n}`); },
    tapLabel('Kembali'), tapLabel('Pengaturan'), shot('71_pengaturan.png'), tapText('Awal bulan keuangan'), tapText('Tanggal 25'), tapLabel('Anggaran'), shot('72_anggaran_gajian.png'),
    async () => { results.push(`start_day=${one("SELECT value AS n FROM app_settings WHERE key = 'month_start_day'").n}`); },
    tapLabel('Pengaturan'), tapText('Backup, restore, ekspor & impor'), tapText('Pilih folder'), shot('73_backup.png'),
    async (page) => { results.push(`backup_files=${await page.evaluate(() => Object.keys(window.__files ?? {}).map((k) => decodeURIComponent(k).split('/').pop()).join())}`); },
    tapLabel('Kembali'), tapLabel('Dashboard'), tapLabel('Foto struk'), confirmAlert('Galeri'), shot('74_struk.png'), tapText('Simpan transaksi'),
    async () => { results.push(`receipt=${one("SELECT title || amount || date AS n FROM transactions WHERE receipt_uri IS NOT NULL")?.n}`); }, shot('75_dashboard.png'),
  ],
});
// 1g) 1.5.0: "untuk apa?" after a transfer, and the contact "Istri"
db.exec("DELETE FROM notif_captures; DELETE FROM transactions; DELETE FROM app_settings WHERE key = 'transfer_contacts'");
const tf = (id, rp, min) => ({ id, packageName: 'x.bca', title: 'Transfer Berhasil', text: `Transfer Rp${rp} ke SITI AMINAH berhasil`, postedAt: at(min) });
dbCall('run', "INSERT OR REPLACE INTO notif_sources (package, label, account_id) VALUES ('x.bca', 'BCA mobile', 'acc_cash')", []);
dbCall('run', "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('notif_capture_enabled', '1')", []);
await session({
  width: 360, height: 740, scheme: 'light', name: 'v15',
  notif: { granted: true, config: null, queue: [tf('t1', '150.000', 0), { id: 'a1', packageName: '@answer', title: `x.bca|${at(0)}`, text: 'sayur', postedAt: at(1) }, tf('t2', '80.000', 20), tf('t3', '45.000', 40)] },
  steps: [
    async (page) => { await page.waitForTimeout(800); }, shot('80_tanya.png'), fill('Tujuan transfer', 'popok'), tapText('Simpan'), shot('81_tanya_lagi.png'), tapLabel('Untuk Sayur'),
    async () => { results.push(`answers=${dbCall('all', "SELECT t.title || t.amount || c.name AS n FROM transactions t JOIN categories c ON c.id = t.category_id ORDER BY t.time", []).map((r) => r.n).join()}`); },
    tapLabel('Pengaturan'), tapText('Catat otomatis dari notifikasi'), shot('82_layar_otomatis.png'), tapText('SITI AMINAH'), fill('Nama panggilan', 'Istri'), shot('83_istri.png'), tapText('Simpan'), scrollMain(250), shot('84_penerima.png'),
    async (page) => { results.push(`wife=${one("SELECT group_concat(title || ':' || tags) AS n FROM transactions").n}`, `ask=${JSON.stringify(await page.evaluate(() => window.__notif.ask))}`); },
  ],
});
db.exec("DELETE FROM goals; DELETE FROM app_settings WHERE key IN ('transfer_contacts','month_start_day','monthly_spending_limit','auto_backup_dir','auto_backup_date'); UPDATE accounts SET opening_balance = 0");
for (const t of ['notif_captures', 'notif_sources', 'transactions']) db.exec(`DELETE FROM ${t}`);
db.exec("DELETE FROM accounts WHERE id <> 'acc_cash'");
db.exec("DELETE FROM app_settings WHERE key LIKE 'notif%' OR key IN ('quick_panel_enabled','evening_summary_enabled','hidden_favorites') OR key = 'last_account_id'");

// 2) Full flow with demo data (390×844)
await session({
  width: 390, height: 844, scheme: 'light', name: 'demo', steps: [
    tapText('Atau coba dengan data contoh'), confirmAlert('Isi data contoh'),
    shot('02_dashboard_atas.png'), scrollMain(620), shot('03_dashboard_grafik.png'), scrollMain(1250), shot('04_dashboard_kategori.png'),
    scrollMain(2000), shot('05_dashboard_kesehatan_insight.png'),
    tapLabel('Transaksi'), shot('06_transaksi.png'),
    tapLabel('Anggaran'), shot('07_anggaran.png'),
    tapLabel('Laporan'), shot('08_laporan.png'), scrollMain(900), shot('09_laporan_analisis.png'),
    tapText('Kalender'), shot('10_kalender.png'),
    tapLabel('Pengaturan'), shot('11_pengaturan.png'),
    tapLabel('Dashboard'), tapLabel('Pengeluaran'), shot('12_form_pengeluaran.png'),
    async (page) => {
      // Fill and save an expense through the real form, then verify the dashboard updated.
      await page.getByLabel('Nominal').fill('125000');
      await page.getByPlaceholder('Contoh: Makan siang').fill('Uji simpan');
      await page.getByText('Pilih kategori').click(); await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(out, '12b_pilih_kategori.png') });
      await page.getByText('Hiburan', { exact: true }).last().click({ force: true }); await page.waitForTimeout(400);
      await page.getByText('Simpan transaksi').click(); await page.waitForTimeout(1200);
      const ok = await page.getByText('Uji simpan').count();
      results.push(`form_save_visible_on_dashboard=${ok > 0}`);
    },
    shot('13_dashboard_setelah_simpan.png'),
    tapLabel('Transfer'),
    async (page) => {
      const before = dbCall('first', "SELECT (SELECT SUM(opening_balance) FROM accounts) + COALESCE((SELECT SUM(CASE WHEN type='income' THEN amount WHEN type='expense' THEN -amount ELSE 0 END) FROM transactions),0) AS t", []).t;
      await page.getByLabel('Nominal').fill('200000');
      await page.getByText('Pilih akun tujuan').click(); await page.waitForTimeout(300);
      await page.getByText('BCA (contoh)', { exact: true }).last().click({ force: true }); await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(out, '14_form_transfer.png') });
      await page.getByText('Simpan transaksi').click(); await page.waitForTimeout(1200);
      const after = dbCall('first', "SELECT (SELECT SUM(opening_balance) FROM accounts) + COALESCE((SELECT SUM(CASE WHEN type='income' THEN amount WHEN type='expense' THEN -amount ELSE 0 END) FROM transactions),0) AS t", []).t;
      results.push(`transfer_total_unchanged=${before === after}`);
    },
    tapLabel('Anggaran'), // quick action opens the add-budget sheet directly
    async (page) => {
      await page.getByText('Pilih kategori').last().click(); await page.waitForTimeout(300);
      await page.getByText('Tagihan & Utilitas', { exact: true }).last().click({ force: true }); await page.waitForTimeout(300);
      await page.getByPlaceholder('Contoh: 2.000.000').fill('300000');
      await page.getByText('Simpan', { exact: true }).last().click(); await page.waitForTimeout(1000);
      results.push(`budget_added=${(await page.getByText('Tagihan & Utilitas').count()) > 0}`);
    },
    shot('17_anggaran_tambah.png'),
    tapLabel('Pengaturan'), tapText('Akun'), shot('18_akun.png'),
    async (page) => { await page.getByLabel('Kembali').click(); await page.waitForTimeout(400); },
    tapText('Transaksi berulang & pengingat'), shot('19_berulang.png'),
    async (page) => { await page.getByLabel('Kembali').click(); await page.waitForTimeout(400); },
    tapText('Backup, restore, ekspor & impor'),
    tapText('Buat file backup'),
    async (page) => { const shared = await page.evaluate(() => window.__shared || []); results.push(`backup_shared=${shared.some((u) => u.endsWith('.json'))}`); },
    shot('20_backup.png'),
    async (page) => { await page.getByLabel('Kembali').click(); await page.waitForTimeout(400); },
    tapText('PIN & biometrik'), tapText('Buat PIN'),
    async (page) => { for (const d of '123456') { await page.getByLabel(d, { exact: true }).click(); } await page.waitForTimeout(400); for (const d of '123456') { await page.getByLabel(d, { exact: true }).click(); } await page.waitForTimeout(1500); },
    async (page) => { const h = dbCall('first', "SELECT value FROM app_settings WHERE key='pin_hash'", []); results.push(`pin_hashed=${!!h && h.value.length === 64 && h.value !== '123456'}`); },
    shot('21_keamanan.png'),
  ],
});

// 2b) Monthly recap from the sample data, shared as a real picture
await session({
  width: 360, height: 740, scheme: 'light', name: 'recap', steps: [
    async (page) => { for (const d of '123456') await page.getByLabel(d, { exact: true }).click(); await page.waitForTimeout(1200); },
    tapLabel('Laporan'), tapText('Rekap bulanan untuk dibagikan'), async (page) => { await page.waitForTimeout(600); }, shot('96_rekap.png'), tapText('Bagikan gambar'), tapLabel('Bulan sebelumnya'),
    async (page) => { await page.getByRole('switch').first().click(); await page.waitForTimeout(400); }, tapText('Bagikan gambar'),
    async (page) => { await page.waitForTimeout(800); const f = await page.evaluate(() => Object.entries(window.__files ?? {}).filter(([k]) => k.endsWith('.png'))); for (const [k, v] of f) writeFileSync(path.join(out, path.basename(k)), Buffer.from(v, 'base64')); results.push(`recap_shared=${f.length}`); },
  ],
});

// 3) Dark mode on the same data
dbCall('run', "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('theme','dark')", []);
await session({ width: 390, height: 844, scheme: 'dark', name: 'dark', steps: [shot('15_kunci_pin_gelap.png'),
  async (page) => { for (const d of '123456') await page.getByLabel(d, { exact: true }).click(); await page.waitForTimeout(1500); results.push(`unlocked=${(await page.getByText('Masukkan PIN').count()) === 0}`); },
  shot('15b_dashboard_gelap.png'), tapLabel('Laporan'), shot('16_laporan_gelap.png')] });

await browser.close();
writeFileSync(path.join(out, 'result.json'), JSON.stringify({ results, errors }, null, 2));
console.log(JSON.stringify({ shots: results.length, checks: results.filter((r) => r.includes('=')), errors }, null, 2));
