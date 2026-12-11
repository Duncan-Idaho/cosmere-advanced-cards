/** La fiche d'acteur : « Soigner » n'y est pas proposée sans rang en Médecine. */
import { medicineRank, TREAT_ID, type SystemActor } from './system';

export interface ActorSheet {
  actor?: SystemActor;
  element: HTMLElement;
}

/**
 * `renderApplicationV2` : retire l'entrée de l'action, y compris en mode édition, le mode par défaut du
 * propriétaire. Le système n'offre pas de filtre de sa liste d'actions ; ses
 * composants sont en place quand ce hook part (`rpg:src/system/applications/component-system/mixin.ts:182-262`).
 */
export function hideUnavailableAction({ actor, element }: ActorSheet): void {
  if (!actor?.actions || medicineRank(actor) >= 1) return;
  for (const action of actor.actions) {
    if (action.system.id !== TREAT_ID) continue;
    for (const entry of element.querySelectorAll(`li[data-item-uuid="${action.uuid}"]`)) {
      entry.remove();
    }
  }
}
