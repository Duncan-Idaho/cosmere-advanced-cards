/** Les jetons visés par un bouton d'application, sans Foundry. */

/**
 * Selon le réglage `applyButtonsTo` du système (`rpg:src/system/settings.ts:74-80`,
 * `rpg:src/system/utils/generic.ts:247-275`) : 0 sélectionnés (le défaut), 1 ciblés, 2 les deux, 3 sélectionnés sinon
 * ciblés, 4 ciblés sinon sélectionnés. Le système 3.2.0 ne déclare plus le type du réglage : enregistrer la fenêtre des
 * réglages le range en texte. Une valeur illisible vaut le défaut.
 */
export function applyTargets<T>(
  setting: unknown,
  selected: readonly T[],
  targeted: readonly T[],
): T[] {
  switch (Number(setting)) {
    case 1:
      return [...targeted];
    case 2:
      return [...new Set([...selected, ...targeted])];
    case 3:
      return [...(selected.length ? selected : targeted)];
    case 4:
      return [...(targeted.length ? targeted : selected)];
    default:
      return [...selected];
  }
}
