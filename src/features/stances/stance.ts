/** La posture d'un personnage : le socle dit laquelle est en cours ; le changement de posture reste celui du système. */
import { ces } from '../../ces';

export const MODALITY = 'stance';
/** Le mode posé par *End Stance* : aucune posture. */
export const END_STANCE = 'end-stance';

export interface StanceEffect {
  active: boolean;
  parent?: { system?: { id?: string; modality?: string | null } } | null;
}

export interface StanceActor {
  uuid: string;
  allApplicableEffects(): Iterable<StanceEffect>;
}

/** Le `system.id` de la posture active, ou `null`. */
export const currentStance = (actor: { uuid: string }): string | null => ces().stance(actor);

/** Les effets actifs de l'objet qui porte la posture courante ; vide s'il n'en a pas. */
export function stanceEffects(actor: StanceActor): StanceEffect[] {
  const stance = currentStance(actor);
  if (!stance) return [];
  return [...actor.allApplicableEffects()].filter(
    (effect) =>
      effect.active &&
      effect.parent?.system?.modality === MODALITY &&
      effect.parent.system.id === stance,
  );
}
