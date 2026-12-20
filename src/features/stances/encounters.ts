/**
 * Ce que l'API du fork d'Advanced Encounters permet (#41, fork 1.3.1.6, `module/action-rules/`) : l'action gratuite de
 * Flame et de Wind devient une action réservée, prise par un bouton du rappel, et le passage de Vigilant à une autre
 * posture est décompté à 0. L'API est détectée à sa présence ; sans elle, les rappels et messages restent seuls.
 *
 * Le groupe n'enregistre que l'identifiant de son filtre ; les ennemis du rappel sont gardés sur le combattant, pour
 * que le filtre les retrouve après un rechargement.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { talentStance, type UsedItem } from './activate';
import type { FlurryStance } from './position-rules';
import { owesStone } from './positions';
import { currentStance, MODALITY, STANCES, type Stance, type StanceActor } from './stance';

const ENCOUNTERS = 'cosmere-advanced-encounters';
export const REGISTER_HOOK = `${ENCOUNTERS}.registerActions`;
const FLAG = 'flurry';
const RECENT = 30;

/** Ce qui ne dépend pas d'une cible, par posture. */
const FREE_USE: Record<FlurryStance, string> = {
  flamestance: 'gain_advantage',
  windstance: 'disengage',
};
const FLURRY_STANCES = Object.keys(FREE_USE) as FlurryStance[];
export const filterId = (stance: FlurryStance) => `${MODULE_ID}.${stance}`;

/** Ce que le rappel garde pour son bouton. */
export interface Flurry {
  stance: FlurryStance;
  combat: string;
  round: number;
  token: string;
  /** Identifiants et noms des jetons ennemis à portée au moment du rappel. */
  enemies: { id: string; name: string }[];
}

interface ActionItem extends UsedItem {
  system: UsedItem['system'] & {
    activation?: { type?: string };
    damage?: { formula?: string | null; type?: string | null };
  };
}

interface ActionContext {
  item: ActionItem;
  actor: Pick<StanceActor, 'getMode'>;
  combatant: {
    getFlag(scope: string, key: string): unknown;
    token?: { id: string; parent: unknown } | null;
  };
  /** Le coût avant ce modificateur, donné aux seuls modificateurs de coût. */
  cost?: { type: string; value: number };
}

interface ActionsApi {
  registerActionFilter(id: string, filter: (context: ActionContext) => boolean): void;
  registerActionCost(
    id: string,
    modifier: (context: ActionContext) => { value: number } | undefined,
  ): void;
  addActionGroup(
    combatant: object,
    group: { name: string; count: number; filter: string },
  ): Promise<void>;
}

interface Combatant {
  tokenId: string | null;
  actor: (StanceActor & { isOwner: boolean }) | null;
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

interface Combat {
  started: boolean;
  round: number;
  combatants: Iterable<Combatant>;
}

export interface FlurryMessage {
  flags?: Record<string, { flurry?: Flurry } | undefined>;
}

export interface Switches {
  /** Les actions réservées : postures activées. */
  stances(): boolean;
  /** Le bouton : postures et rappels de position activés. */
  positions(): boolean;
  vigilant(): boolean;
  /** Le surcoût de Stonestance décompté. */
  stone(): boolean;
}

/** Le fork d'Advanced Encounters décompte-t-il les coûts que le module lui donne ? */
export const countsCosts = () => encountersApi() !== null;

/**
 * Attaquer un allié d'un personnage en Stonestance, à sa portée, coûte une action de plus : une seule, même face à
 * plusieurs gardiens.
 */
export function stoneCost({ item, combatant, cost }: ActionContext): { value: number } | undefined {
  if (cost?.type !== 'act' || cost.value < 1 || !combatant.token) return undefined;
  const targets = [...(game.user as unknown as { targets: Iterable<{ id: string }> }).targets];
  const owes = owesStone(
    combatant.token.parent,
    combatant.token.id,
    targets.map(({ id }) => id),
    item,
  );
  return owes ? { value: cost.value + 1 } : undefined;
}

function encountersApi(): ActionsApi | null {
  const module = (
    game as unknown as {
      modules?: { get(id: string): { active: boolean; api?: Partial<ActionsApi> } | undefined };
    }
  ).modules?.get(ENCOUNTERS);
  return module?.active && typeof module.api?.addActionGroup === 'function'
    ? (module.api as ActionsApi)
    : null;
}

/** La posture qu'un usage de cet objet fait prendre : action du système, ou action d'un talent du Handbook. */
function enteredStance(item: UsedItem): Stance | null {
  if (item.system.modality !== MODALITY) return talentStance(item);
  return STANCES.find((stance) => stance === item.system.id) ?? null;
}

/** Une action avec attaque : un test et des dégâts, qui ne soignent pas. */
function isAttack({ system }: ActionItem): boolean {
  return (
    system.activation?.type === 'skill_test' &&
    Boolean(system.damage?.formula) &&
    system.damage?.type !== 'heal'
  );
}

/**
 * Cette action peut-elle prendre l'action réservée ? Le filtre est appelé chez qui l'utilise : ses cibles disent contre
 * qui. Sans cible, on ne peut pas savoir : l'action est acceptée, et le rappel dit la restriction.
 */
export function fitsFlurry(stance: FlurryStance, { item, actor, combatant }: ActionContext) {
  // Posture quittée : l'action réservée ne sert plus.
  if (currentStance(actor) !== stance) return false;
  if (item.system.id === FREE_USE[stance]) return true;
  if (!isAttack(item)) return false;
  const targets = [...(game.user as unknown as { targets: Iterable<{ id: string }> }).targets];
  if (!targets.length) return true;
  const flurry = combatant.getFlag(MODULE_ID, FLAG) as Pick<Flurry, 'enemies'> | undefined;
  if (!flurry) return true;
  return targets.some((target) => flurry.enemies.some(({ id }) => id === target.id));
}

/** Entrer dans une autre posture depuis Vigilant ne coûte rien. */
export function freeChange({ item, actor }: ActionContext): { value: number } | undefined {
  if (currentStance(actor) !== 'vigilant-stance') return undefined;
  const next = enteredStance(item);
  return next && next !== 'vigilant-stance' ? { value: 0 } : undefined;
}

/** L'action réservée est-elle déjà sur le combattant ? Elle en disparaît à son prochain tour. */
function reserved(combatant: Combatant, stance: FlurryStance): boolean {
  const groups = combatant.getFlag(ENCOUNTERS, 'actionsAvailableGroups');
  return (
    Array.isArray(groups) &&
    (groups as { filter?: string }[]).some((group) => group.filter === filterId(stance))
  );
}

async function reserve(api: ActionsApi, combatant: Combatant, flurry: Flurry): Promise<void> {
  // Les ennemis d'abord : le filtre les lit.
  await combatant.setFlag(MODULE_ID, FLAG, { enemies: flurry.enemies });
  await api.addActionGroup(combatant, {
    name: game.i18n!.localize(`${MODULE_ID}.stances.flurry.${flurry.stance}.name`),
    count: 1,
    filter: filterId(flurry.stance),
  });
}

/** Le bouton du rappel, pour le propriétaire du personnage et le MJ, tant que le round du rappel dure. */
export function addFlurryButton(message: FlurryMessage, html: HTMLElement): void {
  const flurry = message.flags?.[MODULE_ID]?.flurry;
  const api = flurry && encountersApi();
  if (!flurry || !api) return;
  const combat = (
    game as unknown as { combats: { get(id: string): Combat | undefined } }
  ).combats.get(flurry.combat);
  if (!combat?.started || combat.round !== flurry.round) return;
  const combatant = [...combat.combatants].find(({ tokenId }) => tokenId === flurry.token);
  const actor = combatant?.actor;
  if (!combatant || !actor?.isOwner || currentStance(actor) !== flurry.stance) return;
  const content = html.querySelector('.message-content');
  if (!content) return;

  const key = (name: string) => `${MODULE_ID}.stances.flurry.${flurry.stance}.${name}`;
  const taken = reserved(combatant, flurry.stance);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'cac-flurry';
  button.disabled = taken;
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-bolt';
  button.append(icon, ` ${game.i18n!.localize(key(taken ? 'reserved' : 'button'))}`);
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    button.disabled = true;
    reserve(api, combatant, flurry).catch((error: unknown) => {
      button.disabled = false;
      logFeatureError('stances', error);
    });
  });

  const note = document.createElement('p');
  note.className = 'cac-stance-card';
  note.textContent = game.i18n!.format(key('restriction'), {
    enemies: flurry.enemies.map(({ name }) => name).join(', '),
  });
  const bar = document.createElement('div');
  bar.className = 'cac-reactions';
  bar.append(button, note);
  content.append(bar);
}

/** Les rappels récents suivent l'état du combat : réservation faite, tour ou round suivant, posture quittée. */
function watchFlurries(active: () => boolean): void {
  let pending = false;
  const redraw = () => {
    pending = false;
    const { messages } = game as unknown as { messages: { contents: FlurryMessage[] } };
    const { chat } = ui as unknown as { chat?: { updateMessage(message: unknown): unknown } };
    for (const message of messages.contents.slice(-RECENT)) {
      if (message.flags?.[MODULE_ID]?.flurry) void chat?.updateMessage(message);
    }
  };
  const schedule = () => {
    if (pending || !active() || !encountersApi()) return;
    pending = true;
    setTimeout(redraw, 100);
  };
  const hooks = Hooks as unknown as { on(name: string, callback: () => void): void };
  for (const name of ['updateCombatant', 'updateCombat', 'deleteCombat', 'updateActor']) {
    hooks.on(name, schedule);
  }
}

/** Les filtres et le coût, sur chaque poste : c'est celui qui utilise l'action qui la décompte. */
export function registerEncounters(switches: Switches): void {
  const hooks = Hooks as unknown as {
    once(name: string, callback: (api: ActionsApi) => void): void;
  };
  hooks.once(REGISTER_HOOK, (api) => {
    for (const stance of FLURRY_STANCES) {
      api.registerActionFilter(
        filterId(stance),
        (context) => switches.stances() && fitsFlurry(stance, context),
      );
    }
    api.registerActionCost(`${MODULE_ID}.vigilant`, (context) =>
      switches.vigilant() ? freeChange(context) : undefined,
    );
    api.registerActionCost(`${MODULE_ID}.stonestance`, (context) =>
      switches.stone() ? stoneCost(context) : undefined,
    );
  });
  watchFlurries(switches.positions);
}
