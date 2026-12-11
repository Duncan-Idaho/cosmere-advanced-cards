/**
 * Ce que les jets d'une carte ont produit. Un jet de test du système compte son d20 et son dé d'intrigue
 * (`dice/d20-roll.ts:154-205`) ; tout autre jet (`/r 1dp`) n'a que ses dés, dont le dé d'intrigue (`plot-die.ts:26`).
 */
interface Die {
  isPlotDie?: boolean;
  results?: { success?: boolean; failure?: boolean; discarded?: boolean }[];
}

interface CardRoll {
  opportunitiesCount?: number;
  complicationsCount?: number;
  dice?: Die[];
}

export function rolledOutcomes(rolls: readonly unknown[]): {
  opportunity: boolean;
  complication: boolean;
} {
  let opportunity = false;
  let complication = false;
  for (const roll of rolls as CardRoll[]) {
    if (roll.opportunitiesCount !== undefined) {
      opportunity ||= roll.opportunitiesCount > 0;
      complication ||= (roll.complicationsCount ?? 0) > 0;
      continue;
    }
    for (const die of roll.dice ?? []) {
      if (!die.isPlotDie) continue;
      const kept = (die.results ?? []).filter((result) => !result.discarded);
      opportunity ||= kept.some((result) => result.success);
      complication ||= kept.some((result) => result.failure);
    }
  }
  return { opportunity, complication };
}
