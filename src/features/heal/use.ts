/** Ce que la fonction fait à l'utilisation de l'action et à l'arrivée des objets sur un acteur. */
import en from '../../../lang/en.json';
import { MODULE_ID } from '../../constants';
import type { Consumption, CostRule } from '../../focus-cost';
import { imposeDisadvantage, type D20 } from '../../roll-sources';
import { RESUSCITATION_COST, resuscitationDifficulty } from './rules';
import {
  BASIC_ACTIONS_PACK_ID,
  healKind,
  knowsResuscitation,
  medicineRank,
  TREAT_ID,
  type Resuscitation,
  type SystemActor,
  type SystemItem,
} from './system';

export const PACK = `${MODULE_ID}.actions`;

const text = (key: string, data?: Record<string, string>) =>
  data
    ? game.i18n!.format(`${MODULE_ID}.heal.${key}`, data)
    : game.i18n!.localize(`${MODULE_ID}.heal.${key}`);

/** `cosmere-rpg.preUseItem` : « Soigner » demande au moins 1 rang en Médecine ; `false` abandonne. */
export function checkMedicineRank(item: SystemItem, options: { actor?: SystemActor }) {
  if (healKind(item) !== 'treat') return true;
  const actor = options.actor ?? item.actor;
  if (actor && medicineRank(actor) >= 1) return true;
  ui.notifications!.warn(text('warnings.noRank'));
  return false;
}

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

/**
 * `preCreateItem` : le compendium est en anglais ; sur un acteur, l'action prend la langue de qui l'ajoute, sauf si
 * elle a été renommée.
 */
export function localizeAction(item: SystemItem): void {
  if (item.system.id !== TREAT_ID || !(item.parent instanceof Actor)) return;
  if (item.name !== en[`${MODULE_ID}.heal.action.name`]) return;
  const description = text('action.description');
  item.updateSource({
    name: text('action.name'),
    system: { description: { value: description, chat: description, short: description } },
  });
}

/**
 * `createItem` : le système ne donne pas d'office ses actions de base, on glisse « Basic Actions Pack » sur le
 * personnage (`rpg:src/packs/actions/basic-actions-pack.json`). L'action du module accompagne ce pack.
 */
export async function grantWithBasicActions(item: SystemItem, userId: string): Promise<void> {
  const actor = item.parent;
  if (userId !== game.user!.id || item.system.id !== BASIC_ACTIONS_PACK_ID) return;
  if (!(actor instanceof Actor)) return;
  const owner = actor as unknown as SystemActor;
  if (owner.actions.some((action) => action.system.id === TREAT_ID)) return;

  const documents = (await game.packs!.get(PACK)!.getDocuments()) as unknown as SystemItem[];
  const action = documents.find((document) => document.system.id === TREAT_ID);
  if (action) await owner.createEmbeddedDocuments('Item', [action.toObject()]);
}
