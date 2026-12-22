/** Le bouton *Afflicted* d'une carte : un par état différent que le texte du pouvoir pose. */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { askValue } from '../valued-conditions/dialog';
import { buildEffect, type Input } from '../valued-conditions/effect';
import { effectText } from '../valued-conditions';
import { actorOf, isImmune, send, users, type Target } from './apply';
import { amountFormula, readAfflictions, type Affliction, type Resolver } from './parse';

const SYSTEM_ID = 'cosmere-rpg';

/** Les noms anglais des compétences et des surges, tels que les textes les écrivent. */
const SKILLS: Record<string, string> = {
  agility: 'agi',
  athletics: 'ath',
  'heavy weaponry': 'hwp',
  'light weaponry': 'lwp',
  stealth: 'stl',
  thievery: 'thv',
  crafting: 'cra',
  deduction: 'ded',
  discipline: 'dis',
  intimidation: 'inm',
  lore: 'lor',
  medicine: 'med',
  deception: 'dec',
  insight: 'ins',
  leadership: 'lea',
  perception: 'prc',
  persuasion: 'prs',
  survival: 'sur',
  adhesion: 'adh',
  gravitation: 'grv',
  illumination: 'ill',
  transformation: 'trs',
  transportation: 'trp',
  cohesion: 'chs',
  division: 'dvs',
  abrasion: 'abr',
  tension: 'tsn',
  progression: 'prg',
};

type Defense = 'phy' | 'cog' | 'spi';
const DEFENSES: Record<string, Defense> = { physical: 'phy', cognitive: 'cog', spiritual: 'spi' };

export type Caster = Target & {
  system: {
    resources: { foc: { value: number } };
    skills?: Record<string, { rank?: number; mod?: number | { value?: number } } | undefined>;
  };
  items: { get(id: string): Item | undefined };
  getRollData(): object;
  update(data: Record<string, number>): Promise<unknown>;
};

interface Item {
  system: { description?: { value?: string; chat?: string; short?: string } };
}

export interface AfflictingMessage {
  id: string;
  isContentVisible: boolean;
  actorSource: Caster | null;
  itemSource: Item | null;
  hasSkillTest: boolean;
  d20Rolls: { total?: number }[];
  damageRolls: { options: { damageType?: string } }[];
  getFlag(scope: string, key: string): unknown;
}

interface CardTarget {
  uuid: string;
  def: Record<Defense, number>;
}

interface Power {
  caster: Caster;
  afflictions: Affliction[];
  defense: Defense;
}

const key = (name: string) => `${MODULE_ID}.afflicted.${name}`;
const format = (name: string, data: Record<string, string>) => game.i18n!.format(key(name), data);
const warn = (name: string, data: Record<string, string> = {}) =>
  void ui.notifications!.warn(format(`warnings.${name}`, data));

/** Le pouvoir de la carte, s'il annonce l'état. */
export function powerOf(message: AfflictingMessage): Power | null {
  const caster = message.actorSource;
  if (!caster) return null;
  const id = message.getFlag(SYSTEM_ID, 'message.item');
  if (typeof id !== 'string') return null;
  // Une description envoyée au chat ne porte que l'identifiant de l'objet.
  const item = message.itemSource ?? caster.items.get(id);
  const { value, chat, short } = item?.system.description ?? {};
  for (const text of [value, chat, short]) {
    const afflictions = text ? readAfflictions(text) : [];
    if (!afflictions.length) continue;
    const defense = /\b(physical|cognitive|spiritual) defense\b/i.exec(
      text!.replace(/<[^>]*>/g, ''),
    );
    return { caster, afflictions, defense: DEFENSES[defense?.[1]?.toLowerCase() ?? ''] ?? 'phy' };
  }
  return null;
}

function resolver(caster: Caster): Resolver {
  return {
    skill(name) {
      const skill = caster.system.skills?.[SKILLS[name.toLowerCase()] ?? ''];
      if (!skill) return undefined;
      const mod = typeof skill.mod === 'number' ? skill.mod : skill.mod?.value;
      return { rank: skill.rank ?? 0, mod: mod ?? 0 };
    },
    data(path) {
      const found = foundry.utils.getProperty(caster.getRollData(), path) as unknown;
      const value = (found as { value?: unknown } | undefined)?.value ?? found;
      return typeof value === 'number' ? value : undefined;
    },
  };
}

/** Le total du test d'attaque, ou `null` : la carte n'a pas de jet d'attaque. */
function attackTotal(message: AfflictingMessage): number | null {
  if (!message.hasSkillTest || !message.damageRolls.length) return null;
  if (message.damageRolls.some((roll) => roll.options.damageType === 'heal')) return null;
  return message.d20Rolls[0]?.total ?? null;
}

const cardTargets = (message: AfflictingMessage) =>
  (message.getFlag(SYSTEM_ID, 'message.targets') as CardTarget[] | undefined) ?? [];

/**
 * Les cibles au moment du clic : celles de la carte que l'attaque touche (une éraflure est une attaque ratée) ; sans
 * attaque, les jetons visés.
 */
function targetsOf(message: AfflictingMessage, defense: Defense): Target[] | null {
  const total = attackTotal(message);
  const listed = total === null ? [] : cardTargets(message);
  if (listed.length) {
    const hit = listed.filter((target) => total! >= target.def[defense]);
    return hit.length
      ? hit.map((target) => actorOf(target.uuid)).filter((actor) => actor !== null)
      : (warn('noHit'), null);
  }
  const targeted = [...game.user!.targets]
    .map((token) => token.actor as unknown as (Target & { system: Defenses }) | null)
    .filter((actor) => actor !== null);
  if (!targeted.length) return (warn('noTarget'), null);
  if (total === null) return targeted;
  const hit = targeted.filter((actor) => total >= actor.system.defenses[defense].value);
  return hit.length ? hit : (warn('noHit'), null);
}

interface Defenses {
  defenses: Record<Defense, { value: number }>;
}

const costFor = ({ focus }: Affliction, targets: number) =>
  focus ? focus.cost * (focus.perTarget ? targets : 1) : 0;

/** Demande ce que le texte ne dit pas ; `null` : abandon. */
async function complete(input: Input, title: string): Promise<Input | null> {
  let asked = input;
  for (;;) {
    const choice = await askValue(title, 'afflicted', [], asked);
    if (choice?.action !== 'add') return null;
    if (buildEffect('afflicted', choice.input, effectText)) return choice.input;
    asked = choice.input;
    ui.notifications!.warn(game.i18n!.localize(`${MODULE_ID}.valuedConditions.invalid`));
  }
}

async function onClick(
  message: AfflictingMessage,
  power: Power,
  affliction: Affliction,
): Promise<void> {
  const { caster } = power;
  const found = targetsOf(message, power.defense);
  if (!found) return;
  const targets = found.filter((target) => {
    if (!isImmune(target)) return true;
    const data = { actor: target.name, condition: effectText.status('afflicted') };
    ui.notifications!.warn(game.i18n!.format('GENERIC.Warning.ActorConditionImmune', data));
    return false;
  });
  if (!targets.length) return;
  if (!users().activeGM && targets.some((target) => !target.isOwner)) return warn('noGm');

  const cost = costFor(affliction, targets.length);
  const enough = () => caster.system.resources.foc.value >= cost;
  if (!enough()) return warn('noFocus', { name: caster.name });

  const formula = amountFormula(affliction, resolver(caster));
  let input: Input = { formula: formula ?? '', damageType: affliction.type ?? 'vital' };
  if (!formula || !affliction.type) {
    const title = game.i18n!.format(`${MODULE_ID}.valuedConditions.title`, {
      condition: effectText.status('afflicted'),
      actor: targets.map((target) => target.name).join(', '),
    });
    const completed = await complete(input, title);
    if (!completed) return;
    input = completed;
  }
  // Le focus a pu changer pendant la fenêtre.
  if (!enough()) return warn('noFocus', { name: caster.name });
  if (cost) {
    await caster.update({ 'system.resources.foc.value': caster.system.resources.foc.value - cost });
  }
  await send(targets, input, message.id);
  ui.notifications!.info(
    format('placed', {
      effect: buildEffect('afflicted', input, effectText)!.name,
      targets: targets.map((target) => target.name).join(', '),
    }),
  );
}

function label(affliction: Affliction, caster: Caster): string {
  const formula = amountFormula(affliction, resolver(caster)) ?? '…';
  const amount = affliction.type ? `${formula} ${affliction.type}` : formula;
  const name = `${effectText.status('afflicted')} [${amount}]`;
  const { focus } = affliction;
  if (!focus) return name;
  const cost = format(focus.perTarget ? 'focusPerTarget' : 'focus', { cost: String(focus.cost) });
  return `${name} · ${cost}`;
}

function button(
  message: AfflictingMessage,
  power: Power,
  affliction: Affliction,
): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'cac-afflict';
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-droplet';
  element.append(icon, ` ${label(affliction, power.caster)}`);

  const total = attackTotal(message);
  const listed = total === null ? [] : cardTargets(message);
  const hit = listed.filter((target) => total! >= target.def[power.defense]);
  if (listed.length && !hit.length) {
    element.disabled = true;
    element.dataset.tooltip = game.i18n!.localize(key('noHit'));
  } else if (power.caster.system.resources.foc.value < costFor(affliction, hit.length || 1)) {
    element.disabled = true;
    element.dataset.tooltip = format('warnings.noFocus', { name: power.caster.name });
  }

  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même veto que les boutons du système (`rpg:src/system/documents/chat-message.ts:1162-1169`).
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call(`${SYSTEM_ID}.chatMessageInteract`, message, event) === false) return;
    // Un second clic pendant la fenêtre ouverte par le premier ne pose rien.
    element.disabled = true;
    onClick(message, power, affliction)
      .catch((error: unknown) => logFeatureError('afflictedButton', error))
      .finally(() => (element.disabled = false));
  });
  return element;
}

/** Pour le MJ et le propriétaire du lanceur, avant la section des cibles. */
export function addAfflictButtons(message: AfflictingMessage, html: HTMLElement): void {
  const card = html.querySelector('.chat-card');
  if (!card || !message.isContentVisible) return;
  const power = powerOf(message);
  if (!power?.caster.isOwner) return;
  const bar = document.createElement('div');
  bar.className = 'cac-afflictions';
  bar.append(...power.afflictions.map((affliction) => button(message, power, affliction)));
  card.insertBefore(bar, card.querySelector(':scope > .chat-card-tray'));
}
