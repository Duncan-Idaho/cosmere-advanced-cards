/** Les jetons visés par un bouton d'application, sans Foundry. */

/** Les mots de 3.2.1, dans l'ordre des nombres d'avant. La constante du système s'écrit `Prioritise…`, la valeur non. */
const WORDS = [
  'SelectedOnly',
  'TargetedOnly',
  'SelectedAndTargeted',
  'PrioritizeSelected',
  'PrioritizeTargeted',
];

/**
 * Selon le réglage `applyButtonsTo` du système (`rpg:src/system/settings.ts`, `TargetingOptions` ;
 * `rpg:src/system/utils/generic.ts`, `getApplyTargets`) : sélectionnés (le défaut), ciblés, les deux, sélectionnés
 * sinon ciblés, ciblés sinon sélectionnés. Trois formats : un nombre de 0 à 4 (3.1.2), ce nombre en texte (3.2.0, qui ne
 * déclare plus le type du réglage), un mot (3.2.1). Une valeur d'avant garde son sens, même si 3.2.1 ne la convertit
 * pas ; une valeur illisible vaut le défaut.
 */
export function applyTargets<T>(
  setting: unknown,
  selected: readonly T[],
  targeted: readonly T[],
): T[] {
  const word = WORDS.indexOf(setting as string);
  switch (word < 0 ? Number(setting) : word) {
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
