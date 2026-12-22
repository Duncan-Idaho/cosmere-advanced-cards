/**
 * « Vaincu » : combattant marqué et état *Dead* du système, en petite icône sur le jeton comme les autres états (et non
 * en grand comme le crâne du suivi de combat : décision de l'humain, #57). Hors combat, l'icône seule.
 */
import type { FallActor } from './system';

interface Combatant {
  actor: { uuid: string } | null;
  defeated: boolean;
  update(changes: { defeated: boolean }): Promise<unknown>;
}

const status = () =>
  (CONFIG as unknown as { specialStatusEffects: { DEFEATED: string } }).specialStatusEffects
    .DEFEATED;

/**
 * Les combattants de cet acteur, dans tous les combats : deux pour un boss d'Advanced Encounters. L'acteur d'un jeton
 * non lié n'a que ceux de son jeton.
 */
function combatantsOf(actor: FallActor): Combatant[] {
  const { combats } = game as unknown as { combats: Iterable<{ combatants: Iterable<Combatant> }> };
  return [...combats].flatMap((combat) =>
    [...combat.combatants].filter((combatant) => combatant.actor?.uuid === actor.uuid),
  );
}

export const isDefeated = (actor: FallActor) =>
  actor.statuses.has(status()) && combatantsOf(actor).every((combatant) => combatant.defeated);

interface StatusHolder {
  effects: Iterable<{ id: string; statuses: Set<string> }>;
  deleteEmbeddedDocuments(type: 'ActiveEffect', ids: string[]): Promise<unknown>;
}

/**
 * L'inverse : l'état *Dead* quitte l'acteur et ses objets (la blessure mortelle le porte, et reste), et ses combattants
 * ne sont plus vaincus.
 */
export async function revive(actor: FallActor): Promise<void> {
  const { items } = actor as unknown as { items: Iterable<StatusHolder> };
  for (const holder of [actor as unknown as StatusHolder, ...items]) {
    const ids = [...holder.effects]
      .filter((effect) => effect.statuses.has(status()))
      .map((effect) => effect.id);
    if (ids.length) await holder.deleteEmbeddedDocuments('ActiveEffect', ids);
  }
  for (const combatant of combatantsOf(actor)) {
    if (combatant.defeated) await combatant.update({ defeated: false });
  }
}

export async function defeat(actor: FallActor): Promise<void> {
  for (const combatant of combatantsOf(actor)) {
    // Advanced Encounters recopie la mise à jour sur le combattant lié : il est alors déjà marqué.
    if (!combatant.defeated) await combatant.update({ defeated: true });
  }
  await actor.toggleStatusEffect(status(), { active: true });
}
