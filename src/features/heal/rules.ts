/** Les règles du soin, sans Foundry. */

/** « Soigner (Médecine) » (action du module) ou *Field Medicine* (talent du système). */
export type HealKind = 'treat' | 'field';

export const DIFFICULTY = 15;

export const succeeds = (total: number) => total >= DIFFICULTY;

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

/** Le mode du d20 quand la règle impose un désavantage : il annule un avantage. */
export function advantageWithDisadvantage(mode: string | undefined) {
  return mode === 'advantage' ? ('none' as const) : ('disadvantage' as const);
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
