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

/**
 * Les jetons visés par un bouton d'application, selon le réglage `applyButtonsTo` du système
 * (`rpg:src/system/settings.ts:74-80`, `rpg:src/system/utils/generic.ts:247-275`) : 0 sélectionnés, 1 ciblés,
 * 2 les deux, 3 sélectionnés sinon ciblés, 4 ciblés sinon sélectionnés.
 */
export function applyTargets<T>(mode: number, selected: readonly T[], targeted: readonly T[]): T[] {
  if (mode === 0) return [...selected];
  if (mode === 1) return [...targeted];
  if (mode === 3) return [...(selected.length ? selected : targeted)];
  if (mode === 4) return [...(targeted.length ? targeted : selected)];
  return [...new Set([...selected, ...targeted])];
}
