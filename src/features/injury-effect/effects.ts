/**
 * La table des effets de blessure du système et l'état que désigne chaque chiffre du d8. Ses résultats n'ont pas de
 * donnée exploitable (système 3.1.2, `src/packs/tables/injury-effects.json`) : la correspondance ne tient qu'à
 * l'identifiant de la table et au chiffre tiré, jamais au texte.
 */
export const EFFECTS_TABLE_ID = 'VZKozajxpYEmjeL5';
export const EFFECTS_TABLE_UUID = `Compendium.cosmere-rpg.tables.RollTable.${EFFECTS_TABLE_ID}`;

export interface InjuryState {
  status: 'exhausted' | 'slowed' | 'disoriented' | 'surprised' | 'dead';
  /** Niveaux à ajouter, pour un état cumulable. */
  stacks?: number;
}

const exhausted = (stacks: number): InjuryState => ({ status: 'exhausted', stacks });

// 8, la main inutilisable, n'a pas d'état dans le système.
const STATES: Readonly<Record<number, InjuryState>> = {
  1: exhausted(1),
  2: exhausted(1),
  3: exhausted(2),
  4: { status: 'slowed' },
  5: { status: 'slowed' },
  6: { status: 'disoriented' },
  7: { status: 'surprised' },
};

/** L'état à poser pour un tirage, ou `null` s'il n'y en a pas (ou si le résultat est inconnu). */
export function injuryState(tableId: string, total: number): InjuryState | null {
  return tableId === EFFECTS_TABLE_ID ? (STATES[total] ?? null) : null;
}
