/** Les règles du soin, sans Foundry. */

/** « Soigner (Médecine) » (action du module) ou *Field Medicine* (talent du système). */
export type HealKind = 'treat' | 'field';

export const DIFFICULTY = 15;

export const succeeds = (total: number, difficulty = DIFFICULTY) => total >= difficulty;

/** Focus que coûte *Field Medicine* utilisé avec *Resuscitation* (au lieu de 1). */
export const RESUSCITATION_COST = 3;

/** *Resuscitation* : le DD de *Field Medicine* monte de 5 par blessure au-delà de la première. */
export const resuscitationDifficulty = (injuries: number) =>
  DIFFICULTY + 5 * Math.max(0, injuries - 1);

/**
 * La formule du jet de *Field Medicine* : le dé de récupération de la cible, plus les rangs en Médecine du soigneur sur
 * une réussite.
 */
export function recoveryFormula(
  die: string,
  { success, rank }: { success: boolean; rank: number },
) {
  return success && rank ? `${die} + ${rank}` : die;
}
