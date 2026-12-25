/** Ce que le socle change aux coûts en ressources (`rolls.costs`), en règle de coût de ce module. */
import { ces, type CostModifier } from './ces';
import { MODULE_ID } from './constants';
import type { Consumption, CostActor, CostChange, CostRule } from './focus-cost';

const resourceName = (id: string) => {
  const { COSMERE } = CONFIG as unknown as {
    COSMERE?: { resources?: Record<string, { label?: string } | undefined> };
  };
  const label = COSMERE?.resources?.[id]?.label;
  return label ? game.i18n!.localize(label) : id;
};

/** Une entrée du socle sur les coûts laissés par les règles précédentes ; `null` : cette ressource n'est pas dépensée. */
function applyEntry(
  { resource, delta, source }: CostModifier,
  actor: CostActor,
  consumption: Consumption[],
  applied: readonly CostChange[],
): CostChange | null {
  // Un maximum de -1 veut dire « sans limite ».
  const index = consumption.findIndex(
    (entry) =>
      entry.type === 'resource' &&
      entry.resource === resource &&
      (entry.value.min > 0 || entry.value.max !== 0),
  );
  if (index < 0) return null;

  const change = (amount: number) => Math.max(0, amount + delta);
  const entry = consumption[index]!;
  const { min, max } = entry.value;
  const changed = [...consumption];
  changed[index] = entry.clone({ value: { min: change(min), max: max < 0 ? max : change(max) } });

  // Montant proposé par une règle précédente : changé lui aussi. Sinon, un montant libre reste au joueur.
  const proposed = [...applied].reverse().find(({ preset }) => preset?.index === index)
    ?.preset?.amount;
  const choice = proposed === undefined && min !== max ? 'Choice' : '';
  return {
    consumption: changed,
    reason: game.i18n!.format(`${MODULE_ID}.costs.${delta < 0 ? 'less' : 'more'}${choice}`, {
      name: actor.name ?? '',
      source: source.label,
      amount: String(Math.abs(delta)),
      resource: resourceName(resource),
    }),
    preset: proposed === undefined ? undefined : { index, amount: change(proposed) },
  };
}

/** Les entrées retenues par `wanted`, l'une après l'autre. */
export const cesCosts =
  (wanted: (entry: CostModifier) => boolean): CostRule =>
  (item, actor, consumption, applied) => {
    const changes: CostChange[] = [];
    let current = consumption;
    for (const entry of ces().rolls.costs(actor as never, item as never)) {
      const change = wanted(entry) && applyEntry(entry, actor, current, [...applied, ...changes]);
      if (!change) continue;
      changes.push(change);
      current = change.consumption;
    }
    const last = changes.at(-1);
    return last ? { ...last, reason: changes.map(({ reason }) => reason).join(' ') } : null;
  };
