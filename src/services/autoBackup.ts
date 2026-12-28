/** Daily backup into a folder the user chose, and the reminder to keep a copy outside the phone. */
import type { Repo } from '../db/repo';
import { addDays, diffDays, todayJakarta } from '../domain/dates';
import { createBackup, parseBackup } from './backup';

export const DIR_KEY = 'auto_backup_dir';
export const DATE_KEY = 'auto_backup_date';
export const ERROR_KEY = 'auto_backup_error';
export const SHARED_KEY = 'last_backup_at';
const SNOOZE_KEY = 'backup_snooze_until';
export const KEEP_FILES = 14;
const SHARE_EVERY_DAYS = 14;
const SETUP_AFTER_TX = 10;

export interface BackupFolder {
  /** Creates the file and returns its address. */
  write(dir: string, name: string, text: string): Promise<string>;
  read(uri: string): Promise<string>;
  list(dir: string): Promise<{ uri: string; name: string }[]>;
  remove(uri: string): Promise<void>;
}

const NAME = /^FinTrack-backup-(\d{4}-\d{2}-\d{2})(?: \(\d+\))?\.json(?: \(\d+\))?$/;

/** Once a day, unless `force`. The new file is read back before an older one is removed. */
export async function runAutoBackup(repo: Repo, folder: BackupFolder, force = false): Promise<'done' | 'skipped' | 'failed'> {
  const dir = await repo.getSetting(DIR_KEY);
  const today = todayJakarta();
  if (!dir || (!force && (await repo.getSetting(DATE_KEY)) === today)) return 'skipped';
  // After a wipe or on a fresh install there is nothing to save, and old backups must stay.
  if ((await repo.transactionCount()) === 0) return 'skipped';
  let uri: string | null = null;
  try {
    const old = (await folder.list(dir)).filter((f) => NAME.test(f.name));
    const b = await createBackup(repo.raw);
    uri = await folder.write(dir, `FinTrack-backup-${today}.json`, JSON.stringify(b));
    if (parseBackup(await folder.read(uri)).summary.transactions !== b.data.transactions.length) throw new Error('Isi file backup tidak lengkap.');
    const dayOf = (n: string) => NAME.exec(n)![1];
    const days = [...new Set([today, ...old.map((f) => dayOf(f.name))])].sort().reverse().slice(0, KEEP_FILES);
    for (const f of old) if (f.uri !== uri && (dayOf(f.name) === today || !days.includes(dayOf(f.name)))) await folder.remove(f.uri).catch(() => undefined);
    await repo.setSetting(DATE_KEY, today);
    await repo.deleteSetting(ERROR_KEY);
    return 'done';
  } catch (e: any) {
    if (uri) await folder.remove(uri).catch(() => undefined);
    await repo.setSetting(ERROR_KEY, String(e?.message ?? e).slice(0, 200));
    return 'failed';
  }
}

export interface BackupStatus { on: boolean; lastAuto: string | null; error: string | null; lastShared: string | null }
export async function backupStatus(repo: Repo): Promise<BackupStatus> {
  return { on: !!(await repo.getSetting(DIR_KEY)), lastAuto: await repo.getSetting(DATE_KEY), error: await repo.getSetting(ERROR_KEY), lastShared: await repo.getSetting(SHARED_KEY) };
}

export type BackupNotice = { kind: 'failed' | 'setup' | 'share'; days: number | null };
/** At most one thing to ask for on the dashboard; "Nanti" hides it for two weeks. A failure is always shown. */
export async function backupNotice(repo: Repo): Promise<BackupNotice | null> {
  const s = await backupStatus(repo);
  const today = todayJakarta();
  if (s.on && s.error) return { kind: 'failed', days: s.lastAuto ? diffDays(today, s.lastAuto) : null };
  if (((await repo.getSetting(SNOOZE_KEY)) ?? '') > today) return null;
  const real = await repo.raw.first<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE is_demo = 0');
  if (Number(real?.n ?? 0) < SETUP_AFTER_TX) return null;
  if (!s.on) return { kind: 'setup', days: null };
  const days = s.lastShared ? diffDays(today, s.lastShared) : null;
  return days === null || days >= SHARE_EVERY_DAYS ? { kind: 'share', days } : null;
}
export async function snoozeBackup(repo: Repo): Promise<void> {
  await repo.setSetting(SNOOZE_KEY, addDays(todayJakarta(), SHARE_EVERY_DAYS));
}
