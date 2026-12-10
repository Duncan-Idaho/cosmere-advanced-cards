import { createHash } from 'node:crypto';

/** Un nom par dossier de travail : deux worktrees peuvent jouer leurs bancs en même temps. */
export function instanceName(folder: string): string {
  const digest = createHash('sha256').update(folder.toLowerCase()).digest('hex');
  return `cac-e2e-${digest.slice(0, 8)}`;
}
