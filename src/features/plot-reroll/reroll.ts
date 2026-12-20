/**
 * Relance du seul dé d'intrigue d'un message. Le système 3.1.2 compte opportunités et complications sur `results[0]`
 * (`dice/d20-roll.ts:154-205`) : le nouveau résultat passe donc en tête, les anciens restent derrière, marqués relancés
 * et écartés, comme les affiche Foundry. Le total d'un dé ne compte que ses résultats actifs.
 */
import { logFeatureError } from '../log';

interface Result {
  active: boolean;
  discarded?: boolean;
  rerolled?: boolean;
}

interface PlotTerm {
  isPlotDie?: boolean;
  number: number;
  modifiers: string[];
  options: object;
  results: Result[];
  evaluate(): Promise<unknown>;
}

interface CardRoll {
  terms: object[];
  _total: number;
  _evaluateTotal(): number;
  toJSON(): object;
}

interface RollClass {
  fromData(data: object): CardRoll;
  fromTerms(terms: object[]): CardRoll;
}

interface Dice3D {
  showForRoll(...args: unknown[]): Promise<unknown>;
}

const plotTerms = (roll: unknown): PlotTerm[] =>
  ((roll as CardRoll).terms as PlotTerm[]).filter((term) => term.isPlotDie);

export function hasPlotDie(rolls: readonly unknown[]): boolean {
  return rolls.some((roll) => plotTerms(roll).length > 0);
}

/**
 * Un nouveau dé avec le même nombre et les mêmes modificateurs ; avec avantage ou désavantage, le système ouvre sa
 * fenêtre de choix (`dice/modifiers.ts`).
 */
async function freshDie(term: PlotTerm): Promise<PlotTerm> {
  const Die = term.constructor as new (data: object) => PlotTerm;
  const die = new Die({
    number: term.number,
    modifiers: [...term.modifiers],
    options: { ...term.options },
  });
  await die.evaluate();

  // Fenêtre fermée sans choix : un seul dé compte, le premier, sinon les bonus des deux s'ajouteraient.
  const picking = die.modifiers.some((modifier) => modifier.endsWith('p'));
  const kept = die.results.filter((result) => !result.discarded);
  if (picking && kept.length > 1) {
    for (const result of kept.slice(1)) {
      result.discarded = true;
      result.active = false;
    }
  }
  die.results.sort((a, b) => Number(!!a.discarded) - Number(!!b.discarded));
  return die;
}

/**
 * Dice So Nice n'anime pas la mise à jour d'un message : lui montrer les nouveaux dés, aux mêmes personnes. Son échec
 * n'empêche pas d'écrire le résultat.
 */
async function animate(message: ChatMessage, dice: PlotTerm[]): Promise<void> {
  const dice3d = (game as unknown as { dice3d?: Dice3D }).dice3d;
  if (!dice3d) return;
  const { whisper, blind } = message as unknown as { whisper: string[]; blind: boolean };
  try {
    const roll = (Roll as unknown as RollClass).fromTerms([dice[0]!]);
    await dice3d.showForRoll(roll, game.user, true, whisper.length ? whisper : null, blind);
  } catch (error) {
    logFeatureError('plotReroll', error);
  }
}

export async function rerollPlotDie(message: ChatMessage): Promise<void> {
  const fresh: PlotTerm[] = [];
  const rolls: unknown[] = [];
  for (const original of message.rolls as unknown as CardRoll[]) {
    if (!plotTerms(original).length) {
      rolls.push(original);
      continue;
    }
    // Sur une copie : le message ne change que par `update`.
    const roll = (Roll as unknown as RollClass).fromData(
      foundry.utils.deepClone(original.toJSON()),
    );
    for (const term of plotTerms(roll)) {
      const die = await freshDie(term);
      fresh.push(die);
      const old = term.results.map((result) => ({
        ...result,
        active: false,
        rerolled: true,
        discarded: true,
      }));
      term.results = [...die.results, ...old];
    }
    roll._total = roll._evaluateTotal();
    rolls.push(roll);
  }
  await animate(message, fresh);
  await message.update({ rolls } as never);
}
