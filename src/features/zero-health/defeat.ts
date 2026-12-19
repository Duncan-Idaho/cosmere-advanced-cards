/**
 * « Vaincu » : ce que fait le crâne du suivi de combat (`client/applications/sidebar/tabs/combat-tracker.mjs:638-643`),
 * combattant marqué et icône en grand sur le jeton. Hors combat, l'icône seule.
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

export async function defeat(actor: FallActor): Promise<void> {
  for (const combatant of combatantsOf(actor)) {
    // Advanced Encounters recopie la mise à jour sur le combattant lié : il est alors déjà marqué.
    if (!combatant.defeated) await combatant.update({ defeated: true });
  }
  await actor.toggleStatusEffect(status(), { active: true, overlay: true } as never);
}
