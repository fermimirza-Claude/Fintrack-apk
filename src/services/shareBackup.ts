import type { Repo } from '../db/repo';
import { todayJakarta } from '../domain/dates';
import { SHARED_KEY } from './autoBackup';
import { createBackup } from './backup';
import { shareTextFile } from './files';

/** Opens Android's share sheet with a full backup, e.g. for Google Drive. Android does not tell whether it was sent. */
export async function shareBackup(repo: Repo): Promise<void> {
  const b = await createBackup(repo.raw);
  await shareTextFile(`fintrack_backup_${todayJakarta()}.json`, JSON.stringify(b), 'application/json');
  await repo.setSetting(SHARED_KEY, todayJakarta());
}
