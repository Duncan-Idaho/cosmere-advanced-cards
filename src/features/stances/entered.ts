/**
 * La posture qu'un usage fait prendre. Avec le Stormlight Handbook (3.0.1), seul le talent porte la modalité ; l'action
 * qu'il contient a une modalité vide et parfois un autre identifiant (« flame-stance » pour « flamestance »).
 */
import { END_STANCE, MODALITY } from './stance';

export interface UsedItem {
  type: string;
  system: { id?: string; modality?: string | null };
  parent?: unknown;
}

const bare = (id?: string) => id?.replaceAll('-', '');

/** Action du système ou d'un talent ; `null` : elle ne fait prendre aucune posture. */
export function enteredStance(item: UsedItem): string | null {
  const { id, modality } = item.system;
  if (modality === MODALITY) return id && id !== END_STANCE ? id : null;
  if (item.type !== 'action' || modality) return null;
  const talent = item.parent as Partial<UsedItem> | null | undefined;
  if (talent?.type !== 'talent' || talent.system?.modality !== MODALITY) return null;
  // Une autre action du talent (une réaction, par exemple) ne fait pas prendre la posture.
  return id && bare(id) === bare(talent.system.id) ? talent.system.id! : null;
}
