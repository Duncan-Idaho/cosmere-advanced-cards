/** Ce que la fonction fait à l'utilisation de l'action : coût, difficulté, désavantage de qui se soigne. */
import { MODULE_ID } from '../../constants';
import type { Consumption, CostRule } from '../../focus-cost';
import { imposeDisadvantage, type D20 } from '../../roll-sources';
import { RESUSCITATION_COST, resuscitationDifficulty } from './rules';
import {
  healKind,
  knowsResuscitation,
  type Resuscitation,
  type SystemActor,
  type SystemItem,
} from './system';

const text = (key: string, data?: Record<string, string>) =>
  data
    ? game.i18n!.format(`${MODULE_ID}.heal.${key}`, data)
    : game.i18n!.localize(`${MODULE_ID}.heal.${key}`);

/**
 * *Field Medicine* utilisé avec *Resuscitation* sur une cible visée *Unconscious* ou *Dead* : le DD, et `dead` si une
 * cible est morte. `null` : pas le talent, pas une action de *Field Medicine*, ou aucune cible à terre.
 */
export function resuscitation(item: SystemItem, actor: SystemActor): Resuscitation | null {
  if (healKind(item) !== 'field' || !knowsResuscitation(actor)) return null;
  const fallen = [...game.user!.targets]
    .map((token) => token.actor as unknown as SystemActor | null)
    .filter((target) => target?.statuses.has('unconscious') || target?.statuses.has('dead'));
  if (!fallen.length) return null;
  const dc = Math.max(
    ...fallen.map((target) => resuscitationDifficulty(target!.system.injuries?.value ?? 0)),
  );
  return { dc, ...(fallen.some((target) => target!.statuses.has('dead')) && { dead: true }) };
}

/** Règle de coût : 3 focus au lieu de 1 pour *Field Medicine* utilisé avec *Resuscitation*. */
export const resuscitationCost: CostRule = (item, actor, consumption) => {
  const owner = actor as unknown as SystemActor;
  const dc = resuscitation(item as unknown as SystemItem, owner)?.dc;
  if (dc === undefined) return null;
  const index = consumption.findIndex(
    (entry) => entry.type === 'resource' && entry.resource === 'foc',
  );
  if (index < 0) return null;
  const entry = consumption[index] as Consumption;
  const changed = [...consumption];
  changed[index] = entry.clone({ value: { min: RESUSCITATION_COST, max: RESUSCITATION_COST } });
  return {
    consumption: changed,
    reason: text('resuscitation.reason', { amount: String(RESUSCITATION_COST), dc: String(dc) }),
    preset: { index, amount: RESUSCITATION_COST },
  };
};

/**
 * `cosmere-rpg.preItemRoll` : se soigner, c'est cibler son propre jeton ; le test a alors un désavantage. Il est posé
 * à l'évaluation, après le dialogue de jet, qui sinon l'effacerait (`rpg:src/system/dice/d20-roll.ts:252-288`).
 */
export function penalizeSelfTreatment(
  roll: D20 & { options: { cacSelf?: boolean; cacResuscitation?: Resuscitation } },
  item: SystemItem,
): void {
  const actor = item.actor;
  if (!healKind(item) || !actor) return;
  const revival = resuscitation(item, actor);
  if (revival) roll.options.cacResuscitation = revival;
  const self = [...game.user!.targets].some(
    (token) => (token.actor as { uuid?: string } | null)?.uuid === actor.uuid,
  );
  if (!self) return;

  roll.options.cacSelf = true;
  const evaluate = roll.evaluate.bind(roll);
  roll.evaluate = (...args) => {
    imposeDisadvantage(roll);
    ui.notifications!.info(text('selfDisadvantage'));
    return evaluate(...args);
  };
}
