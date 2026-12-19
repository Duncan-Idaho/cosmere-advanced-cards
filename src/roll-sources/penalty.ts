/**
 * Pénalité sur le résultat d'un test (#66) : un terme visible ajouté au jet à son évaluation, et un résultat qui ne
 * descend pas sous 0. La limite est posée sur la classe des jets, pas sur un jet : le total est recalculé après coup
 * (icônes du système qui ajoutent un d20, carte relue après un rechargement).
 */
import type { RollOptions, SourceState } from './state';

export interface PenalizedRoll {
  terms: unknown[];
  options: RollOptions;
  resetFormula(): void;
}

/** Ajoute au jet, avant son évaluation, les pénalités que le joueur n'a pas décochées. */
export function applyPenalties(roll: PenalizedRoll, sources: SourceState[]): void {
  for (const source of sources) {
    if (source.penalty?.off) source.penalty = undefined;
    if (!source.penalty) continue;
    const { OperatorTerm, NumericTerm } = foundry.dice.terms;
    roll.terms.push(
      new OperatorTerm({ operator: '-' }),
      new NumericTerm({ number: source.penalty.value, options: { flavor: source.name } }),
    );
    roll.resetFormula();
  }
}

const isPenalized = ({ cacSources }: RollOptions) =>
  !!cacSources?.sources.some(({ penalty }) => penalty && !penalty.off);

interface D20Prototype {
  options: RollOptions;
  getHTML(): Promise<string | undefined>;
}

/** Les totaux de la carte : le système les additionne sans passer par `total` (`dice/d20-roll.ts`, `getHTML`). */
const NEGATIVE_ENTRY = /(?<open><h4 class="dice-total[^"]*">\s*)-\d+/g;

const floored = new WeakSet<object>();

/**
 * Pose la limite à 0 sur la classe `D20Roll` du système, reconnue à ses accesseurs : son nom peut être réduit à la
 * construction. Une seule fois.
 */
export function installPenaltyFloor(rollClasses: readonly { prototype: object }[]): void {
  const prototype = rollClasses.find((type) => 'hasRolledOpportunity' in type.prototype)
    ?.prototype as D20Prototype | undefined;
  if (!prototype) throw new Error('classe D20Roll du système introuvable');
  if (floored.has(prototype)) return;
  floored.add(prototype);

  let owner: object | null = prototype;
  while (owner && !Object.getOwnPropertyDescriptor(owner, 'total')) {
    owner = Object.getPrototypeOf(owner) as object | null;
  }
  const total = owner && Object.getOwnPropertyDescriptor(owner, 'total')!.get;
  if (!total) throw new Error('total du jet introuvable');
  Object.defineProperty(prototype, 'total', {
    configurable: true,
    get(this: D20Prototype) {
      const value = total.call(this) as number;
      return isPenalized(this.options) ? Math.max(0, value) : value;
    },
  });

  const getHTML = prototype.getHTML;
  prototype.getHTML = async function (this: D20Prototype) {
    const html = await getHTML.call(this);
    return isPenalized(this.options) ? html?.replace(NEGATIVE_ENTRY, '$<open>0') : html;
  };
}
