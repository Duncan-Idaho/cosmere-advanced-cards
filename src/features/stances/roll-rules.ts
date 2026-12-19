/** Ce qu'une posture change à un jet (#37) : règles seules, sans Foundry. */
import type { Stance } from './stance';

export type Mode = 'none' | 'advantage' | 'disadvantage';
export type Die = 'd20' | 'plot' | 'damage';

/**
 * `applied` : avantage posé ; `elsewhere` : le d20 en avait déjà un, au joueur de choisir un autre dé ; `cancelled` :
 * il annule un désavantage.
 */
export type Outcome = 'applied' | 'elsewhere' | 'cancelled';

/** La compétence dont la posture avantage les tests. */
const ADVANTAGE_SKILL: Partial<Record<Stance, string>> = {
  flamestance: 'inm',
  ironstance: 'ins',
  windstance: 'agi',
};

const PHYSICAL_SKILLS = ['agi', 'ath', 'hwp', 'lwp', 'stl', 'thv'];
const OPPORTUNITY = 20;
const BLOOD_BONUS = 2;

export const grantsAdvantage = (stance: Stance, skill: string | null | undefined) =>
  !!skill && ADVANTAGE_SKILL[stance] === skill;

export const widensOpportunity = (
  stance: Stance,
  skill: string | null | undefined,
  isAttack: boolean,
) => stance === 'bloodstance' && (isAttack || PHYSICAL_SKILLS.includes(skill ?? ''));

/** Le seuil d'opportunité abaissé, à partir de celui de l'action s'il en a un. */
export const lowerOpportunity = (threshold: unknown) =>
  (typeof threshold === 'number' ? threshold : OPPORTUNITY) - BLOOD_BONUS;

/** Pose l'avantage de la posture sur un test dont le d20 et le dé d'intrigue ont déjà un mode. */
export function planAdvantage(d20: Mode, plot: Mode) {
  // Les deux s'annulent : le désavantage tombe, aucun dé n'est doublé pour eux.
  if (d20 === 'disadvantage') return { d20: 'none' as Mode, plot, outcome: 'cancelled' as Outcome };
  if (plot === 'disadvantage')
    return { d20, plot: 'none' as Mode, outcome: 'cancelled' as Outcome };
  if (d20 === 'advantage') return { d20, plot, outcome: 'elsewhere' as Outcome };
  return { d20: 'advantage' as Mode, plot, outcome: 'applied' as Outcome };
}

export interface Modes {
  d20: Mode;
  plot: Mode;
  /** Les dés de dégâts de la fenêtre d'attaque. */
  damage: Mode[];
}

export interface Advantage {
  outcome: Outcome;
  /** Le dé qui porte l'avantage de la posture ; absent si le joueur l'a retiré ou pas encore posé. */
  die?: Die | undefined;
}

/**
 * Après un clic du joueur dans la fenêtre : suit le dé qui porte l'avantage de la posture, et annule les deux si un
 * désavantage vient d'être posé. Un avantage retiré par le joueur le reste.
 */
export function followClick(advantage: Advantage, modes: Modes): Modes {
  if (advantage.outcome === 'cancelled') return modes;

  const next = { ...modes, damage: [...modes.damage] };
  const pending = advantage.outcome === 'elsewhere' || advantage.die !== undefined;
  const penalty = next.d20 === 'disadvantage' || next.plot === 'disadvantage';
  if (pending && penalty) {
    if (next.d20 === 'disadvantage') next.d20 = 'none';
    else next.plot = 'none';
    if (advantage.die === 'd20' && next.d20 === 'advantage') next.d20 = 'none';
    if (advantage.die === 'plot' && next.plot === 'advantage') next.plot = 'none';
    if (advantage.die === 'damage') {
      const index = next.damage.indexOf('advantage');
      if (index >= 0) next.damage[index] = 'none';
    }
    advantage.outcome = 'cancelled';
    advantage.die = undefined;
    return next;
  }

  const holds = {
    // En `elsewhere`, l'avantage du d20 n'est pas celui de la posture.
    d20: advantage.outcome === 'applied' && next.d20 === 'advantage',
    plot: next.plot === 'advantage',
    damage: next.damage.includes('advantage'),
  };
  if (!advantage.die || !holds[advantage.die]) {
    advantage.die = (['d20', 'plot', 'damage'] as const).find((die) => holds[die]);
  }
  return next;
}
