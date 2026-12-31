/** Les jetons visés par un bouton d'application, sans Foundry. */

/** À qui vont les boutons d'application ; aussi la fin des clés de leurs textes. */
export type ApplyMode = 'selected' | 'targeted' | 'both' | 'selectedFirst' | 'targetedFirst';

const MODES: readonly ApplyMode[] = [
  'selected',
  'targeted',
  'both',
  'selectedFirst',
  'targetedFirst',
];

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
export function applyMode(setting: unknown): ApplyMode {
  const word = WORDS.indexOf(setting as string);
  return MODES[word < 0 ? Number(setting) : word] ?? 'selected';
}

/** Les jetons que ce réglage désigne. */
export function applyTargets<T>(
  setting: unknown,
  selected: readonly T[],
  targeted: readonly T[],
): T[] {
  switch (applyMode(setting)) {
    case 'targeted':
      return [...targeted];
    case 'both':
      return [...new Set([...selected, ...targeted])];
    case 'selectedFirst':
      return [...(selected.length ? selected : targeted)];
    case 'targetedFirst':
      return [...(targeted.length ? targeted : selected)];
    default:
      return [...selected];
  }
}
