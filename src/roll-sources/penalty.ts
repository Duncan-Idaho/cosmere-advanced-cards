/**
 * Bonus et pénalité sur le résultat d'un test (#66) : un terme visible ajouté au jet à son évaluation, et un résultat
 * pénalisé qui ne descend pas sous 0. La limite est posée sur la classe des jets, pas sur un jet : le total est recalculé après coup
 * (icônes du système qui ajoutent un d20, carte relue après un rechargement).
 */
import { wrap } from '../wrap';
import type { RollOptions, SourceState } from './state';

export interface PenalizedRoll {
  terms: unknown[];
  options: RollOptions;
  resetFormula(): void;
}

/**
 * Un crochet dans la légende d'un terme rend la formule illisible, et la carte perd son jet. Le socle n'en écrit pas,
 * mais un nom peut aussi venir d'un autre module (`api.ts`, hook `collectRollSources`).
 */
const flavorOf = ({ name }: SourceState) => name.replace(/[[\]]/g, '');

/** Ajoute au jet, avant son évaluation, les bonus et les pénalités que le joueur n'a pas décochés. */
export function applyAmounts(roll: PenalizedRoll, sources: SourceState[]): void {
  for (const [kind, operator] of [
    ['bonus', '+'],
    ['penalty', '-'],
  ] as const) {
    for (const source of sources) {
      if (source[kind]?.off) source[kind] = undefined;
      if (!source[kind]) continue;
      const { OperatorTerm, NumericTerm } = foundry.dice.terms;
      roll.terms.push(
        new OperatorTerm({ operator }),
        new NumericTerm({ number: source[kind].value, options: { flavor: flavorOf(source) } }),
      );
      roll.resetFormula();
    }
  }
}

const isPenalized = ({ cacSources }: RollOptions) =>
  !!cacSources?.sources.some(({ penalty }) => penalty && !penalty.off);

interface D20Prototype {
  options: RollOptions;
}

/** Les totaux de la carte : le système les additionne sans passer par `total` (`dice/d20-roll.ts`, `getHTML`). */
const NEGATIVE_ENTRY = /(?<open><h4 class="dice-total[^"]*">\s*)-\d+/g;

const floored = new WeakSet<object>();

/**
 * Pose la limite à 0 sur la classe `D20Roll` du système, reconnue à ses accesseurs : son nom peut être réduit à la
 * construction. Une seule fois.
 */
export function installPenaltyFloor(rollClasses: readonly { prototype: object }[]): void {
  const index = rollClasses.findIndex((type) => 'hasRolledOpportunity' in type.prototype);
  const prototype = rollClasses[index]?.prototype;
  if (!prototype) throw new Error('classe D20Roll du système introuvable');
  if (floored.has(prototype)) return;
  const path = `CONFIG.Dice.rolls.${index}.prototype`;

  const total = wrap<D20Prototype>(prototype, path, 'total', function (original) {
    const value = original() as number;
    return isPenalized(this.options) ? Math.max(0, value) : value;
  });
  if (!total) throw new Error('total du jet introuvable');
  floored.add(prototype);

  wrap<D20Prototype>(prototype, path, 'getHTML', async function (original) {
    const html = (await original()) as string | undefined;
    return isPenalized(this.options) ? html?.replace(NEGATIVE_ENTRY, '$<open>0') : html;
  });
}
