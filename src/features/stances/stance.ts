/**
 * La posture d'un personnage, telle que le système la tient : `actor.getMode('stance')` (`system.id` de l'objet utilisé,
 * `actor.ts:713` du système 3.1.2). Le changement de posture reste celui du système (`actor.ts:661`).
 */
export const STANCES = [
  'vigilant-stance',
  'flamestance',
  'ironstance',
  'vinestance',
  'stonestance',
  'windstance',
  'bloodstance',
] as const;

export type Stance = (typeof STANCES)[number];

export const MODALITY = 'stance';
/** Le mode posé par *End Stance* : aucune posture. */
export const END_STANCE = 'end-stance';

export interface StanceEffect {
  active: boolean;
  parent?: { system?: { id?: string; modality?: string | null } } | null;
}

export interface StanceActor {
  uuid: string;
  getMode(modality: string): unknown;
  setMode(modality: string, mode: string): Promise<void>;
  allApplicableEffects(): Iterable<StanceEffect>;
}

/** La posture active, ou `null` (aucune, *End Stance*, ou mode inconnu). */
export function currentStance(actor: Pick<StanceActor, 'getMode'>): Stance | null {
  const mode = actor.getMode(MODALITY);
  return STANCES.find((stance) => stance === mode) ?? null;
}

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
