/**
 * Le bouton *Afflicted* d'une carte : un par état différent que le pouvoir pose. Le socle dit l'état, son montant et sa
 * fin ; ici, la comparaison à la défense, l'éraflure, l'option payée en focus et le clic.
 */
import {
  attackTotal,
  cardTargets,
  hitTargets,
  targetedDefense,
  type AttackMessage,
  type Defense,
} from '../../attack-cards';
import {
  actorFromUuid,
  cardButton,
  hasActiveGM,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, CES_ID, type EffectTemplate, type StateValues } from '../../ces';
import { MODULE_ID } from '../../constants';
import { askAfflicted } from './ask';
import { announced, type Announced } from './focus-option';

const SYSTEM_ID = 'cosmere-rpg';
const STATUS = 'afflicted';

type Target = CardActor & {
  system: { defenses: Record<Defense, { value: number }> };
};

type Caster = CardActor & {
  system: { resources: { foc: { value: number } } };
  items: { get(id: string): Item | undefined };
  update(data: Record<string, number>): Promise<unknown>;
};

interface Item {
  uuid: string;
  name: string;
  system: { description?: { value?: string } };
}

export interface AfflictingMessage extends CardMessage, AttackMessage {
  actorSource: Caster | null;
  itemSource: Item | null;
}

interface Affliction {
  template: EffectTemplate;
  value: StateValues['afflicted'] | null;
  focus: Announced['focus'];
  hint: Announced['hint'] | undefined;
}

interface Power {
  caster: Caster;
  item: Item;
  afflictions: Affliction[];
  defense: Defense;
}

const key = (name: string) => `${MODULE_ID}.afflicted.${name}`;
const format = (name: string, data: Record<string, string>) => game.i18n!.format(key(name), data);
const warn = (name: string, data: Record<string, string> = {}) =>
  void ui.notifications!.warn(format(`warnings.${name}`, data));
const statusName = () => game.i18n!.localize('COSMERE.Status.Afflicted');

type Found = NonNullable<ReturnType<ReturnType<typeof ces>['catalog']['find']>>;

/** Le socle pose cet état lui-même à l'usage : un bouton le poserait une seconde fois. */
function appliedByRule({ from }: Found, { on, value }: EffectTemplate): boolean {
  if (ces().rules.mode('action.use') !== 'auto' || on === 'hit' || !value) return false;
  if (from !== 'module' && from !== 'builtin') return from === 'item';
  const { settings } = game as unknown as {
    settings: { get(scope: string, key: string): unknown };
  };
  return settings.get(CES_ID, 'catalogApply') !== 'announce';
}

const isAfflicting = ({ status, target }: EffectTemplate) =>
  status === STATUS && target === 'targets';

/** Les *Afflicted* à poser d'un clic sur la carte de cet objet. */
function afflictionsOf(item: Item): Affliction[] {
  const rule = ces().catalog.find(item);
  const templates = (rule?.applies ?? []).filter(isAfflicting);
  if (!rule || !templates.length) return [];
  const options = announced(item.system.description?.value ?? '');
  return templates.flatMap((template, index) =>
    appliedByRule(rule, template)
      ? []
      : [
          {
            template,
            value: (template.value as StateValues['afflicted'] | undefined) ?? null,
            focus: options[index]?.focus ?? null,
            hint: options[index]?.hint,
          },
        ],
  );
}

/** Tout ce que l'usage de cet objet propose est sur le bouton de sa carte : il ne faut pas une seconde carte. */
export function coversUse(item: object): boolean {
  const rule = ces().catalog.find(item as Item);
  return !!rule?.applies?.length && rule.applies.every(isAfflicting) && !rule.removes?.length;
}

/** Le pouvoir de la carte, s'il annonce l'état. */
function powerOf(message: AfflictingMessage): Power | null {
  const caster = message.actorSource;
  const id = message.getFlag(SYSTEM_ID, 'message.item');
  if (!caster || typeof id !== 'string') return null;
  // Une description envoyée au chat ne porte que l'identifiant de l'objet.
  const item = message.itemSource ?? caster.items.get(id);
  const afflictions = item ? afflictionsOf(item) : [];
  if (!item || !afflictions.length) return null;
  const defense = targetedDefense(item.system.description?.value ?? '');
  return { caster, item, afflictions, defense };
}

/**
 * Les cibles au moment du clic : celles de la carte que l'attaque touche (une éraflure est une attaque ratée) ; sans
 * attaque, les jetons visés.
 */
function targetsOf(message: AfflictingMessage, defense: Defense): Target[] | null {
  const total = attackTotal(message);
  if (total !== null && cardTargets(message).length) {
    const hit = hitTargets(message, total, defense);
    return hit.length
      ? hit.flatMap(({ uuid }) => actorFromUuid<Target>(uuid) ?? [])
      : (warn('noHit'), null);
  }
  const targeted = [...game.user!.targets].flatMap(
    (token) => (token.actor as unknown as Target | null) ?? [],
  );
  if (!targeted.length) return (warn('noTarget'), null);
  if (total === null) return targeted;
  const hit = targeted.filter((actor) => total >= actor.system.defenses[defense].value);
  return hit.length ? hit : (warn('noHit'), null);
}

const costFor = ({ focus }: Affliction, targets: number) =>
  focus ? focus.cost * (focus.perTarget ? targets : 1) : 0;

const immune = (actor: Target) =>
  !!(actor.system as { immunities?: { condition?: Record<string, boolean> } }).immunities
    ?.condition?.[STATUS];

const warnImmune = (actor: Target) =>
  void ui.notifications!.warn(
    game.i18n!.format('GENERIC.Warning.ActorConditionImmune', {
      actor: actor.name,
      condition: statusName(),
    }),
  );

/** Le combattant de qui agit, quand la fin se compte sur ses tours. */
function casterCombatant(caster: Caster): string | null {
  const { combats } = game as unknown as {
    combats: Iterable<{
      started: boolean;
      combatants: Iterable<{ id: string; actor: { uuid: string } | null }>;
    }>;
  };
  for (const { started, combatants } of combats) {
    if (!started) continue;
    for (const { id, actor } of combatants) if (actor?.uuid === caster.uuid) return id;
  }
  return null;
}

async function onClick(
  message: AfflictingMessage,
  { caster, item, defense }: Power,
  affliction: Affliction,
): Promise<void> {
  const susceptible = targetsOf(message, defense)?.filter((target) => {
    if (immune(target)) warnImmune(target);
    return !immune(target);
  });
  if (!susceptible?.length) return;
  // Sans MJ, seulement les personnages de qui clique ; les autres sont laissés, et ne coûtent rien.
  const targets = susceptible.filter((target) => hasActiveGM() || target.isOwner);
  if (targets.length < susceptible.length) warn('noGm');
  if (!targets.length) return;

  const cost = costFor(affliction, targets.length);
  const enough = () => caster.system.resources.foc.value >= cost;
  if (!enough()) return warn('noFocus', { name: caster.name });

  const names = targets.map(({ name }) => name).join(', ');
  const value =
    affliction.value ?? (await askAfflicted(`${statusName()} : ${names}`, affliction.hint));
  if (!value) return;
  // Le focus a pu changer pendant la fenêtre.
  if (!enough()) return warn('noFocus', { name: caster.name });
  if (cost) {
    await caster.update({ 'system.resources.foc.value': caster.system.resources.foc.value - cost });
  }
  const { duration, turnOf } = affliction.template;
  const posed: string[] = [];
  for (const target of targets) {
    // Le socle l'écrit, par le MJ actif quand la cible n'est pas au joueur.
    const result = await ces().states.apply(target, STATUS, {
      value,
      origin: item.uuid,
      reason: { rule: MODULE_ID, label: item.name, item: item.uuid, message: message.id },
      ...(duration && { duration }),
      ...(turnOf === 'origin' && { start: { combatant: casterCombatant(caster) } }),
    });
    if (result.ok) posed.push(target.name);
    else if (result.refused === 'immune') warnImmune(target);
    else warn(result.refused === 'noGM' ? 'noGm' : 'refused', { name: target.name });
  }
  if (!posed.length) return;
  ui.notifications!.info(
    format('placed', { effect: stateLabel(value), targets: posed.join(', ') }),
  );
}

const stateLabel = (value: Affliction['value']) =>
  `${statusName()} [${value ? `${value.formula} ${value.damageType}` : '…'}]`;

function label({ value, focus }: Affliction): string {
  const name = stateLabel(value);
  if (!focus) return name;
  const cost = format(focus.perTarget ? 'focusPerTarget' : 'focus', { cost: String(focus.cost) });
  return `${name} · ${cost}`;
}

function button(
  message: AfflictingMessage,
  power: Power,
  affliction: Affliction,
): HTMLButtonElement {
  const total = attackTotal(message);
  const hit = total === null ? [] : hitTargets(message, total, power.defense);
  const missed = total !== null && cardTargets(message).length > 0 && !hit.length;
  const { value: focus } = power.caster.system.resources.foc;
  const poor = focus < costFor(affliction, hit.length || 1);

  const element = cardButton(
    'afflictedButton',
    message,
    { className: 'cac-afflict', icon: 'fa-droplet', label: label(affliction) },
    !missed && !poor,
    async () => {
      await onClick(message, power, affliction);
      return true;
    },
  );
  if (missed) element.dataset.tooltip = game.i18n!.localize(key('noHit'));
  else if (poor) element.dataset.tooltip = format('warnings.noFocus', { name: power.caster.name });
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
