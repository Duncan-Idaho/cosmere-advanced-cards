/**
 * Prise de posture avec le Stormlight Handbook (3.0.1). Le système ne change de posture que si l'action utilisée porte
 * la modalité (`item.ts:1422` du système 3.1.2). Dans le Handbook, seul le talent la porte ; l'action qu'il contient a
 * une modalité vide et parfois un autre identifiant (« flame-stance » pour « flamestance »).
 */
import { MODALITY, STANCES, type StanceActor } from './stance';

export interface UsedItem {
  type: string;
  system: { id?: string; modality?: string | null };
  parent?: unknown;
  actor?: StanceActor | null;
}

const bare = (id?: string) => id?.replaceAll('-', '');

/** `cosmere-rpg.useItem`, chez qui utilise l'action : fait prendre la posture du talent, si le système ne l'a pas fait. */
export async function takeTalentStance(item: UsedItem): Promise<void> {
  if (item.type !== 'action' || item.system.modality) return;
  const talent = item.parent as Partial<UsedItem> | null | undefined;
  if (talent?.type !== 'talent' || talent.system?.modality !== MODALITY) return;
  const stance = STANCES.find((id) => id === talent.system!.id);
  // Une autre action du talent (une réaction, par exemple) ne fait pas prendre la posture.
  if (!stance || bare(item.system.id) !== bare(stance)) return;
  await item.actor?.setMode(MODALITY, stance);
}
