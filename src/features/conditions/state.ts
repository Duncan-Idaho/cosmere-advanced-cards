/** Les états d'un acteur, lus en un seul endroit. */
export interface ConditionActor {
  statuses: Set<string>;
  appliedEffects: Iterable<{ statuses: Set<string>; system: { stacks?: number | null } }>;
}

export const hasCondition = (actor: ConditionActor, status: string): boolean =>
  actor.statuses.has(status);

/**
 * Le niveau d'*Exhausted*, additionné sur les effets en vigueur qui le portent, comme la fiche du système
 * (`applications/actor/components/conditions.ts:121-131` du système 3.1.2). Jamais par les modifications que ces
 * effets apportent à l'acteur : elles ne s'appliquent plus en Foundry 14.
 */
export function exhaustedLevel(actor: ConditionActor): number {
  let level = 0;
  for (const { statuses, system } of actor.appliedEffects) {
    if (statuses.has('exhausted')) level += system.stacks ?? 1;
  }
  return level;
}
