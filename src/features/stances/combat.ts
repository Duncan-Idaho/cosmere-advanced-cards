/** Fin des postures avec le combat : à sa suppression, un seul client, le MJ actif, fait « End Stance ». */
import { logFeatureError } from '../log';
import { currentStance, END_STANCE, MODALITY, type StanceActor } from './stance';

export interface EndedCombat {
  combatants: Iterable<{ actor: StanceActor | null }>;
}

export async function endStances(combat: EndedCombat): Promise<void> {
  // Plusieurs combattants peuvent partager un acteur (jetons liés).
  const actors = new Map<string, StanceActor>();
  for (const { actor } of combat.combatants) if (actor) actors.set(actor.uuid, actor);

  for (const actor of actors.values()) {
    try {
      // Pas `clearMode` : il ne désactive pas l'effet (`actor.ts:693` du système).
      if (currentStance(actor)) await actor.setMode(MODALITY, END_STANCE);
    } catch (error) {
      logFeatureError('stances', error);
    }
  }
}
