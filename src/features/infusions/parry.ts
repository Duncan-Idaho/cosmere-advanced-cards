/**
 * *Tension Parry* (#169) : sur la carte de la dernière attaque, tant que les dégâts ne sont pas infligés, un bouton par
 * cible que l'on peut protéger. Il pose l'infusion qui durcit la défense, prend la réaction, et relève la défense
 * physique que dit la carte. La carte ne sait pas quelle défense est visée : le joueur en juge.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  ownerIds,
  postCard,
  type CardMessage,
} from '../../cards';
import { ces } from '../../ces';
import { MODULE_ID } from '../../constants';
import { attackOf } from '../stance-reactions/card';
import { reactionAvailable, spendReaction } from '../stance-reactions/encounters';
import type { ReactionMessage } from '../stance-reactions/system';
import { group } from './binding';
import { text, type InfusedActor } from './places';

const FEATURE = 'infusions';
const SURGE = 'tsn';
const TALENT = 'tension-parry';
/** Sur la carte d'attaque : les cibles qui ont reçu les dégâts, et celles déjà protégées. */
const DAMAGED_FLAG = 'parryDamaged';
/** Sur la carte d'attaque, et sur qui protège, par carte : c'est ce que lit le MJ actif pour changer la carte. */
export const PARRIED_FLAG = 'parried';
const DELAY = 100;

interface OwnedItem {
  uuid: string;
  name: string;
  type: string;
  system: { id?: string };
  effects?: Iterable<{ changes?: { key: string; value: unknown }[] }>;
  /** Ce qu'un talent contient. */
  items?: Iterable<OwnedItem>;
}

interface ParryToken {
  uuid: string;
  actor: ParryActor | null;
}

interface ParryActor extends InfusedActor {
  statuses?: Set<string>;
  system: {
    resources: { inv?: { value: number; max: number } };
    defenses: { phy: { value: number } };
  };
  items?: Iterable<OwnedItem>;
  getActiveTokens?(linked?: boolean, document?: boolean): { uuid: string }[];
  getFlag(scope: string, key: string): unknown;
  update(changes: object): Promise<unknown>;
}

interface Target {
  uuid: string;
  name: string;
  def: { phy: number };
}

interface AttackCard extends CardMessage {
  update(changes: object): Promise<unknown>;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  canUserModify(user: unknown, action: 'update'): boolean;
}

export interface Parry {
  author: ParryActor;
  talent: string;
  /** L'action qui durcit la défense. */
  origin: string;
}

const messages = () =>
  (game as unknown as { messages: { contents: AttackCard[] } }).messages.contents;

const isAttack = (message: CardMessage) => attackOf(message as unknown as ReactionMessage) !== null;

const targetsOf = (message: CardMessage) =>
  (message.getFlag('cosmere-rpg', 'message.targets') as Target[] | undefined) ?? [];

const listed = (message: CardMessage, flag: string) =>
  (message.getFlag(MODULE_ID, flag) as string[] | undefined) ?? [];

const parriedBy = (author: ParryActor, message: CardMessage) =>
  (author.getFlag(MODULE_ID, `${PARRIED_FLAG}.${message.id}`) as string[] | undefined) ?? [];

const nested = (items: Iterable<OwnedItem> | undefined): OwnedItem[] =>
  [...(items ?? [])].flatMap((item) => [item, ...nested(item.items)]);

/** Le bonus de défense physique que l'action range dans ses effets. */
const bonusOf = ({ effects }: OwnedItem) =>
  Math.max(
    0,
    ...[...(effects ?? [])].flatMap(({ changes }) =>
      (changes ?? [])
        .filter(({ key }) => key.includes('defenses.phy'))
        .map(({ value }) => Number(value) || 0),
    ),
  );

/** Ce personnage a-t-il de quoi protéger ? Un talent améliore l'action : la meilleure des deux est prise. */
export function parryOf(author: ParryActor): Parry | null {
  if (author.statuses?.has('dead') || author.statuses?.has('unconscious')) return null;
  const items = nested(author.items);
  const talent = items.find(({ system }) => system.id === TALENT);
  if (!talent || (author.system.resources.inv?.value ?? 0) < 1) return null;
  const [origin] = items
    .filter((item) => {
      if (item.type !== 'action') return false;
      const rule = ces().catalog.find(item as never)?.infuses;
      // Raidir les habits de quelqu'un ne vaut jamais pour soi.
      return rule?.surge === SURGE && rule.into.includes('self') && rule.into.includes('character');
    })
    .sort((a, b) => bonusOf(b) - bonusOf(a));
  return origin && reactionAvailable(author)
    ? { author, talent: talent.name, origin: origin.uuid }
    : null;
}

const tokenOf = (actor: ParryActor) => actor.getActiveTokens?.(false, true)[0] ?? null;

/** Soi, ou un allié à portée d'après les jetons. Sans jeton, la portée ne se juge pas : le joueur la connaît. */
function covers(author: ParryActor, target: ParryActor): boolean {
  if (author.uuid === target.uuid) return true;
  const [own, other] = [tokenOf(author), tokenOf(target)];
  if (!own || !other) return (author.type === 'adversary') === (target.type === 'adversary');
  const { positions } = ces();
  return positions
    .alliesWithin(own as never, positions.reach(author as never))
    .includes(other.uuid);
}

/** Qui peut protéger cette cible, sans regarder qui clique. */
export function parriesFor(message: CardMessage, uuid: string): Parry[] {
  const target = actorFromUuid<ParryActor>(uuid);
  if (!target) return [];
  const attacker = (message as unknown as ReactionMessage).actorSource?.uuid;
  const placed = ((canvas?.tokens?.placeables ?? []) as unknown as ParryToken[]).map(
    ({ actor }) => actor,
  );
  const own = (game.user as unknown as { character?: ParryActor | null }).character;
  const actors = new Map(
    [target, own, ...placed].flatMap((actor) => (actor ? [[actor.uuid, actor] as const] : [])),
  );
  return [...actors.values()].flatMap((actor) =>
    actor.uuid !== attacker && covers(actor, target) ? (parryOf(actor) ?? []) : [],
  );
}

/** Les écritures l'une après l'autre : le système inflige les dégâts à toutes les cibles à la fois. */
let queue: Promise<unknown> = Promise.resolve();

/** Chez qui vient d'infliger les dégâts, complets ou d'effleurement : il est trop tard pour protéger. */
export function noteDamage(
  message: Pick<CardMessage, 'getFlag'>,
  target: string,
): Promise<unknown> {
  const card = message as AttackCard;
  const next = queue.then(async () => {
    if (listed(card, DAMAGED_FLAG).includes(target) || !parriesFor(card, target).length) return;
    if (!card.canUserModify(game.user, 'update')) return;
    await card.setFlag(MODULE_ID, DAMAGED_FLAG, [...listed(card, DAMAGED_FLAG), target]);
  });
  queue = next.catch(() => {});
  return next;
}

/** La défense de la cible maintenant, sur la carte : les coches du système et de nos cartes la suivent. */
async function raise(card: AttackCard, protectedNow: readonly string[]): Promise<void> {
  const parried = listed(card, PARRIED_FLAG);
  const added = protectedNow.filter((uuid) => !parried.includes(uuid));
  if (!added.length) return;
  const targets = targetsOf(card).map((target) =>
    added.includes(target.uuid)
      ? { ...target, def: { ...target.def, phy: defenseNow(target) } }
      : target,
  );
  await card.update({
    flags: {
      'cosmere-rpg': { message: { targets } },
      [MODULE_ID]: { [PARRIED_FLAG]: [...parried, ...added] },
    },
  });
}

const defenseNow = ({ uuid, def }: Target) =>
  Math.max(def.phy, actorFromUuid<ParryActor>(uuid)?.system.defenses.phy.value ?? 0);

interface ActorChanges {
  flags?: Record<string, { [PARRIED_FLAG]?: Record<string, string[]> } | undefined>;
}

/** Chez tous les clients : le MJ actif change la carte, qui est souvent à un autre ; sans lui, qui peut l'écrire. */
export async function onParried(changes: ActorChanges, user: string): Promise<void> {
  const parried = changes.flags?.[MODULE_ID]?.[PARRIED_FLAG];
  if (!parried) return;
  const { activeGM } = (game as unknown as { users: { activeGM?: { isSelf?: boolean } | null } })
    .users;
  if (!(activeGM ? activeGM.isSelf : user === game.user!.id)) return;
  for (const [id, targets] of Object.entries(parried)) {
    const card = messages().find((message) => message.id === id);
    if (card?.canUserModify(game.user, 'update')) await raise(card, targets);
  }
}

async function ask(title: string, most: number): Promise<number | null> {
  const input = document.createElement('input');
  input.type = 'number';
  input.name = 'points';
  input.setAttribute('min', '1');
  input.setAttribute('max', String(most));
  input.setAttribute('value', '1');
  const content = document.createElement('div');
  content.append(group(text('binding.points'), input));
  const dialog = foundry.applications.api.DialogV2 as unknown as {
    wait(config: object): Promise<number | string | null | undefined>;
  };
  const points = await dialog.wait({
    window: { title },
    classes: ['cac-parry-window'],
    position: { width: 420 },
    content: content.innerHTML,
    buttons: [
      {
        action: 'ok',
        label: text('parry.ok'),
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) =>
          Math.floor(Number(form.querySelector<HTMLInputElement>('[name="points"]')!.value)),
      },
      { action: 'cancel', label: text('ask.cancel'), callback: () => 'cancel' },
    ],
    rejectClose: false,
  });
  return typeof points === 'number' && points >= 1 ? points : null;
}

const warn = (key: string) => void ui.notifications!.warn(text(key));

const isSettled = (message: CardMessage, target: string, author: ParryActor) =>
  [
    ...listed(message, DAMAGED_FLAG),
    ...listed(message, PARRIED_FLAG),
    ...parriedBy(author, message),
  ].includes(target);

/** Rend vrai si rien n'a été fait : le bouton peut resservir. */
async function parry(
  message: CardMessage,
  { author, talent, origin }: Parry,
  target: Target,
): Promise<boolean> {
  const self = author.uuid === target.uuid;
  // Sur soi, l'infusion n'a pas de points : seul son premier round se paie.
  const most = self ? 1 : (author.system.resources.inv?.value ?? 0);
  const points = await ask(text('parry.title', { talent, target: target.name }), most);
  if (points === null) return true;
  // La fenêtre a pu rester ouverte pendant que la suite se jouait.
  if (isSettled(message, target.uuid, author)) {
    warn('parry.late');
    return false;
  }
  const { inv } = author.system.resources;
  if (points > Math.min(most, inv?.value ?? 0)) {
    warn('binding.noInvestiture');
    return true;
  }
  if (!reactionAvailable(author)) {
    warn('parry.noReaction');
    return true;
  }
  const result = await ces().infusions.infuse(author as never, {
    surge: SURGE,
    points,
    into: self ? 'self' : target.uuid,
    origin,
  });
  if (!result.ok) {
    warn(result.refused === 'noGM' ? 'warnings.noGm' : 'warnings.failed');
    return true;
  }
  const defense = String(defenseNow(target));
  await author.update({
    'system.resources.inv.value': inv!.value - points,
    [`flags.${MODULE_ID}.${PARRIED_FLAG}.${message.id}`]: [
      ...parriedBy(author, message),
      target.uuid,
    ],
  });
  await spendReaction(author, talent);
  const line = text('parry.done', { name: author.name, target: target.name, defense });
  // Ni l'auteur ni les points d'un adversaire ne se disent aux joueurs.
  const whisper = author.type === 'adversary' ? ownerIds(author) : [];
  await postCard(
    author,
    cardContent('cac-infusion-card', [
      line,
      text('parry.paid', { talent, points: String(points) }),
    ]),
    whisper,
    {},
  );
  return false;
}

/** Une attaque suivante a commencé : la précédente est jouée. */
const isLatest = (message: CardMessage) =>
  [...messages()].reverse().find(isAttack)?.id === message.id;

export function drawParry(message: CardMessage, html: HTMLElement): void {
  if (!message.isContentVisible || !isAttack(message) || !isLatest(message)) return;
  const body = html.querySelector('.chat-card');
  if (!body) return;
  const buttons = targetsOf(message).flatMap((target) => {
    const parries = parriesFor(message, target.uuid).filter(
      ({ author }) => author.isOwner && !isSettled(message, target.uuid, author),
    );
    return parries.map((one) => {
      const named = parries.length > 1 || game.user!.isGM;
      const label = text(named ? 'parry.buttonNamed' : 'parry.button', {
        talent: one.talent,
        name: one.author.name,
        target: target.name,
      });
      const element = cardButton(
        FEATURE,
        message,
        { className: 'cac-parry', icon: 'fa-shield-halved', label },
        true,
        () => parry(message, one, target),
      );
      element.dataset.tooltip = text('parry.tooltip');
      return element;
    });
  });
  if (!buttons.length) return;
  const section = document.createElement('div');
  section.className = 'cac-binding';
  section.append(...buttons);
  body.insertBefore(section, body.querySelector(':scope > .chat-card-tray'));
}

/** Les dernières attaques se redessinent quand une autre arrive, ou quand change ce qui permet de protéger. */
export function watchParries(isActive: () => boolean): void {
  let pending = false;
  const redraw = () => {
    pending = false;
    const { chat } = ui as unknown as { chat?: { updateMessage(message: unknown): unknown } };
    for (const message of messages().filter(isAttack).slice(-2)) void chat?.updateMessage(message);
  };
  const schedule = () => {
    if (pending || !isActive()) return;
    pending = true;
    setTimeout(redraw, DELAY);
  };
  const on = Hooks.on.bind(Hooks) as unknown as (
    hook: string,
    callback: (...args: never[]) => void,
  ) => void;
  on('createChatMessage', (message: CardMessage) => {
    if (isAttack(message)) schedule();
  });
  on('updateActor', (_: unknown, changes: { system?: { resources?: { inv?: unknown } } }) => {
    if (changes.system?.resources?.inv) schedule();
  });
  on('updateCombatant', (_: unknown, changes: { flags?: Record<string, unknown> }) => {
    if (changes.flags?.['cosmere-advanced-encounters']) schedule();
  });
}
