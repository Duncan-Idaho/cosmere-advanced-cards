/** Ce que la fonction fait à l'utilisation de l'action et à l'arrivée des objets sur un acteur. */
import en from '../../../lang/en.json';
import { MODULE_ID } from '../../constants';
import { advantageWithDisadvantage } from './rules';
import {
  BASIC_ACTIONS_PACK_ID,
  healKind,
  medicineRank,
  TREAT_ID,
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

interface D20 {
  terms: unknown[];
  options: { advantageMode?: string; cacSelf?: boolean };
  evaluate(...args: unknown[]): unknown;
  resetFormula(): void;
}

/**
 * `cosmere-rpg.preItemRoll` : se soigner, c'est cibler son propre jeton ; le test a alors un désavantage. Il est posé
 * à l'évaluation, après le dialogue de jet, qui sinon l'effacerait (`rpg:src/system/dice/d20-roll.ts:252-288`).
 */
export function penalizeSelfTreatment(roll: D20, item: SystemItem): void {
  const actor = item.actor;
  if (!healKind(item) || !actor) return;
  const self = [...game.user!.targets].some(
    (token) => (token.actor as { uuid?: string } | null)?.uuid === actor.uuid,
  );
  if (!self) return;

  roll.options.cacSelf = true;
  const evaluate = roll.evaluate.bind(roll);
  roll.evaluate = (...args) => {
    const mode = advantageWithDisadvantage(roll.options.advantageMode);
    const d20 = roll.terms[0] as { number: number; modifiers: string[] };
    d20.number = mode === 'disadvantage' ? 2 : 1;
    d20.modifiers = mode === 'disadvantage' ? ['kl'] : [];
    roll.options.advantageMode = mode;
    roll.resetFormula();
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
