/**
 * Prise de posture avec le Stormlight Handbook (3.0.1). Le système ne change de posture que si l'action utilisée porte
 * la modalité (`item.ts:1422` du système 3.1.2). Dans le Handbook, seul le talent la porte ; l'action qu'il contient a
 * une modalité vide et parfois un autre identifiant (« flame-stance » pour « flamestance »).
 */
import { MODALITY, STANCES, type Stance, type StanceActor } from './stance';

export interface UsedItem {
  type: string;
  system: { id?: string; modality?: string | null };
  parent?: unknown;
  actor?: StanceActor | null;
}

const bare = (id?: string) => id?.replaceAll('-', '');

/** La posture du talent du Handbook dont cette action fait prendre la posture, ou `null`. */
export function talentStance(item: UsedItem): Stance | null {
  if (item.type !== 'action' || item.system.modality) return null;
  const talent = item.parent as Partial<UsedItem> | null | undefined;
  if (talent?.type !== 'talent' || talent.system?.modality !== MODALITY) return null;
  const stance = STANCES.find((id) => id === talent.system!.id);
  // Une autre action du talent (une réaction, par exemple) ne fait pas prendre la posture.
  return stance && bare(item.system.id) === bare(stance) ? stance : null;
}

/** `cosmere-rpg.useItem`, chez qui utilise l'action : fait prendre la posture du talent, si le système ne l'a pas fait. */
export async function takeTalentStance(item: UsedItem): Promise<void> {
  const stance = talentStance(item);
  if (stance) await item.actor?.setMode(MODALITY, stance);
}
