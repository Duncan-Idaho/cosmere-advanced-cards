/**
 * Les cartes des règles du socle (#137) : un bouton pour une règle en manuel, une phrase et parfois une annulation pour
 * ce qu'il a fait seul. L'annonce n'arrive que chez un client, celui qui joue la règle : c'est lui qui écrit la carte, et
 * qui la change quand la règle a été jouée. Il n'a pas toujours le droit de changer celle d'un autre.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  followActors,
  hasActiveGM,
  isBack,
  postCard,
  redraw,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, onCes, type RuleEvent, type RuleRequest, type UndoToken } from '../../ces';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { GM_ONLY_FLAG, hideFromPlayers } from '../zero-health/gm-only';
import {
  audienceOf,
  isAnnounced,
  isOffered,
  isReminder,
  isShown,
  itemOf,
  linesOf,
  text,
} from './events';
import { doneBy, drawDone, joined, type Done } from './posed';
import { installStrikes, note, pending, strikeNeeded, struckBy, type Strike } from './strikes';

const SETTING = 'ruleCards';
const AUTO = 'statesOnDamage';
export const FLAG = 'ruleCard';
const CLASS = 'cac-rule-card';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.ruleCards': boolean;
    'cosmere-advanced-cards.statesOnDamage': boolean;
  }
}

/** Ce que garde le message : de quoi jouer la règle, ou l'annuler, même après un rechargement. */
interface RuleCard {
  phase: 'due' | 'reminder' | 'done';
  request: RuleRequest;
  undo: UndoToken[];
  /** Les effets attendent que les cibles soient touchées (ou effleurées) : la carte reste en attente. */
  strikes?: Strike;
  /** Ce que l'action a posé et retiré (`action.use`). */
  done?: Done[];
}

interface StoredMessage extends CardMessage {
  update(changes: object): Promise<unknown>;
  canUserModify(user: unknown, action: 'update'): boolean;
}

const messages = () =>
  (game as unknown as { messages: { contents: StoredMessage[] } }).messages.contents;

const cardOf = (message: CardMessage) => message.getFlag(MODULE_ID, FLAG) as RuleCard | undefined;

/** Deux demandes de la même chose : la carte en attente et la règle jouée, dont les cibles ont pu être réduites. */
const subject = ({ rule, actor, data }: RuleRequest) =>
  JSON.stringify([rule, actor, data.item, data.injury, data.stance, data.only]);

const waitingFor = (request: RuleRequest) =>
  messages().filter((message) => {
    const card = cardOf(message);
    return card?.phase === 'due' && subject(card.request) === subject(request);
  });

/** Règle jouée, notée sur le personnage quand la carte est à un autre : qui la joue possède le personnage. */
const playedKey = (message: CardMessage) => `rulesPlayed.${message.id}`;

const rule = (request: RuleRequest) => request.rule === 'action.use';

/** Les cartes l'une après l'autre : deux cibles servies de suite s'ajoutent à la même. */
let writing: Promise<unknown> = Promise.resolve();

/** Chez le client qui joue la règle. */
export function onRule(event: RuleEvent, ruleCards: boolean): Promise<void> {
  const next = writing.then(() => write(event, ruleCards));
  writing = next.catch(() => {});
  return next;
}

async function write(event: RuleEvent, ruleCards: boolean): Promise<void> {
  const { phase, request, undo } = event;
  const actor = actorFromUuid<EffectActor>(request.actor);
  if (!actor) return;
  const done = phase === 'done' && rule(request) ? doneBy(event) : [];
  const content = () => cardContent(CLASS, linesOf(event, actor, done.length > 0));
  let unwritten = false;
  if (phase === 'done') {
    const waiting = waitingFor(request);
    // Une carte qui attend des dégâts sert encore pour les cibles suivantes.
    const striking = waiting.filter((message) => cardOf(message)!.strikes).at(-1);
    if (striking && (!done.length || striking.canUserModify(game.user, 'update'))) {
      const card = cardOf(striking)!;
      const all = joined(card.done ?? [], done);
      if (done.length)
        await striking.update({ flags: { [MODULE_ID]: { [FLAG]: { ...card, done: all } } } });
      return;
    }
    let updated = false;
    for (const message of waiting) {
      if (!message.canUserModify(game.user, 'update')) {
        // La carte garde son texte, son bouton se grise ; ce qui a été fait est dit par une nouvelle carte.
        if (!cardOf(message)!.strikes) await actor.setFlag(MODULE_ID, playedKey(message), true);
        unwritten = true;
        continue;
      }
      const card: RuleCard = { phase, request, undo, done };
      await message.update({ content: content(), flags: { [MODULE_ID]: { [FLAG]: card } } });
      updated = true;
    }
    if (updated) return;
  }
  const reminder = isReminder(event);
  const wanted =
    phase === 'done'
      ? isAnnounced(event) || (unwritten && done.length > 0)
      : reminder || isOffered(event);
  if (!wanted || !isShown(event, ruleCards)) return;
  const strikes = phase === 'due' && rule(request) ? strikeNeeded(itemOf(request)) : null;
  const card: RuleCard = {
    phase: reminder ? 'reminder' : phase,
    request,
    undo,
    ...(strikes && { strikes }),
    ...(done.length && { done }),
  };
  const { whisper, blind, gmOnly } = audienceOf(event, actor);
  const flags = { [FLAG]: card, ...(gmOnly && { [GM_ONLY_FLAG]: true }) };
  await postCard(actor, content(), whisper, flags, blind ? { blind } : {});
}

const warn = (key: string) => void ui.notifications!.warn(text(key));

/** Rend vrai si la règle n'a pas été jouée : le bouton peut resservir. */
async function run(request: RuleRequest): Promise<boolean> {
  if (await ces().rules.run(request)) return false;
  // `action.maintain` se joue chez qui clique, MJ ou pas : usage refusé, non payé, ou effet déjà fini.
  if (request.rule === 'action.maintain') warn('notMaintained');
  // Sans MJ, le socle ne joue que ce que les droits de qui clique permettent.
  else warn(hasActiveGM() ? 'nothing' : 'noGm');
  return true;
}

/**
 * L'action utilisée, par la carte ou depuis la fiche : ses cartes « Maintenir » en attente se grisent, pour ne pas la
 * payer et la prolonger deux fois. Chez qui l'utilise, qui n'a pas toujours le droit de changer la carte.
 */
async function onUsed(item: { uuid: string; actor?: EffectActor | null }): Promise<void> {
  const { actor } = item;
  if (!actor) return;
  for (const message of messages()) {
    const card = cardOf(message);
    if (card?.phase !== 'due' || card.request.rule !== 'action.maintain') continue;
    if (card.request.data.item === item.uuid) {
      await actor.setFlag(MODULE_ID, playedKey(message), true);
    }
  }
}

/** Joue la demande sur les cibles touchées qui l'attendent encore. */
async function runStruck({ request, strikes }: RuleCard): Promise<void> {
  const item = request.data.item as string;
  const targets = pending(item, strikes!);
  if (!targets.length) return warn('noDamage');
  if (await run({ ...request, data: { ...request.data, targets } })) return;
  await note(item, 'done', targets);
}

/** Des dégâts viennent d'être infligés : en automatique, la dernière carte de cet objet pose ses états. */
async function onStruck(item: string): Promise<void> {
  if (!game.settings!.get(MODULE_ID, AUTO)) return;
  const card = messages()
    .map(cardOf)
    .filter((card) => card?.strikes && card.request.data.item === item)
    .at(-1);
  if (card && pending(item, card.strikes!).length) await runStruck(card);
}

/** Les cibles notées, sous la phrase de la carte. */
function struckLines({ request, strikes }: RuleCard): HTMLElement[] {
  const struck = struckBy(request.data.item as string);
  return (strikes === 'graze' ? (['hit', 'graze'] as const) : (['hit'] as const)).flatMap((key) => {
    const names = struck[key].flatMap((uuid) => actorFromUuid(uuid)?.name ?? []);
    if (!names.length) return [];
    const line = document.createElement('p');
    line.className = `cac-struck-${key}`;
    line.textContent = text(`struck.${key}`, { names: names.join(', ') });
    return [line];
  });
}

interface EffectActor extends CardActor {
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  system?: { resources?: { hea?: { value: number } } };
}

/** Une règle qui n'a plus lieu d'être : le personnage a repris conscience, ou est retombé. */
const isPending = (actor: EffectActor, { rule }: RuleRequest) =>
  rule !== 'health.recover' ||
  ((actor.system?.resources?.hea?.value ?? 0) > 0 && ces().states.has(actor, 'unconscious'));

/**
 * Un effet qui dépend du jet, sur une cible qui n'est pas à ce joueur : seul le MJ sait si elle est touchée, c'est lui qui
 * l'applique (décision de l'humain, #190).
 */
function isForGm(request: RuleRequest): boolean {
  if (game.user!.isGM || !rule(request)) return false;
  const item = itemOf(request);
  const onRoll = (item && ces().catalog.find(item as never))?.applies?.some(
    ({ target, on }) => target === 'targets' && (on === 'hit' || on === 'graze'),
  );
  const targets = (request.data.targets as string[] | undefined) ?? [];
  return !!onRoll && targets.some((uuid) => !actorFromUuid(uuid)?.isOwner);
}

/** La dernière carte qui a posé cet effet : une condition reposée garde son identifiant. */
const isLastFor = (message: CardMessage) => (effect: string) =>
  messages()
    .filter((one) =>
      cardOf(one)?.done?.some((done) => done.kind === 'placed' && done.effect === effect),
    )
    .at(-1)?.id === message.id;

function hint(key: string): HTMLElement {
  const line = document.createElement('p');
  line.className = 'cac-rule-hint';
  line.textContent = text(key);
  return line;
}

const BUTTONS: Partial<Record<RuleRequest['rule'], { icon: string; label: string }>> = {
  'health.recover': { icon: 'fa-bed', label: 'button.recover' },
  'injury.state': { icon: 'fa-user-injured', label: 'button.injury' },
  'life.return': { icon: 'fa-heart-pulse', label: 'button.life' },
  'action.use': { icon: 'fa-check', label: 'button.use' },
  'action.maintain': { icon: 'fa-hourglass-half', label: 'button.maintain' },
};

function draw(message: CardMessage, html: HTMLElement): void {
  if (hideFromPlayers(message, html)) return;
  const card = cardOf(message);
  const section = card && message.isContentVisible && html.querySelector(`.${CLASS}`);
  if (!section) return;
  const { phase, request, undo, strikes } = card;
  const auto = !!strikes && !!game.settings!.get(MODULE_ID, AUTO);
  const done = card.done ?? [];
  if (strikes) section.append(...struckLines(card));
  if (auto) {
    const targets = (request.data.targets as string[] | undefined) ?? [];
    if (!targets.every((uuid) => done.some(({ actor }) => actor === uuid)))
      section.append(hint('onDamage'));
  }
  const actor = actorFromUuid<EffectActor>(request.actor);
  if (done.length) {
    drawDone(SETTING, message, section, done, {
      item: request.data.item,
      canUndo: !!actor?.isOwner,
      isLast: isLastFor(message),
    });
  }
  if (!actor?.isOwner) return;
  const shape = BUTTONS[request.rule];
  if (phase === 'due' && strikes) {
    if (auto) return;
    section.append(
      cardButton(
        SETTING,
        message,
        { className: 'cac-rule-run', icon: shape!.icon, label: text(shape!.label) },
        true,
        async () => {
          await runStruck(card);
          return true;
        },
      ),
    );
    return;
  }
  if (phase === 'due' && isForGm(request)) {
    section.append(hint('gmApplies'));
    return;
  }
  if (phase === 'due' && shape) {
    const played = !!actor.getFlag(MODULE_ID, playedKey(message));
    if (played && request.rule === 'action.maintain') section.append(hint('used'));
    section.append(
      cardButton(
        SETTING,
        message,
        { className: 'cac-rule-run', icon: shape.icon, label: text(shape.label) },
        !played && isPending(actor, request),
        () => run(request),
      ),
    );
  }
  if (phase !== 'done' || done.length || !undo.length) return;
  section.append(
    cardButton(
      SETTING,
      message,
      { className: 'cac-rule-undo', icon: 'fa-rotate-left', label: text('undo') },
      undo.some((token) => !isBack(actor, token)),
      async () => {
        for (const token of undo) await ces().states.restore(token);
      },
    ),
  );
}

export function register(): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  const auto = `${MODULE_ID}.settings.${AUTO}`;
  game.settings!.register(MODULE_ID, AUTO, {
    name: `${auto}.name`,
    hint: `${auto}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  onCes('rule', (event) => {
    onRule(event, game.settings!.get(MODULE_ID, SETTING)).catch((error: unknown) =>
      logFeatureError(SETTING, error),
    );
  });
  const hooks = Hooks as unknown as { on(name: string, callback: unknown): void };
  hooks.on('cosmere-rpg.useItem', (item: Parameters<typeof onUsed>[0]) => {
    onUsed(item).catch((error: unknown) => logFeatureError(SETTING, error));
  });
  followActors([FLAG], isActive);
}

/** Toujours : une carte écrite garde ses boutons, et celle du retour de conscience suit un autre réglage. */
export function isActive(): boolean {
  return true;
}

/** Au `setup`, les classes du système sont en place ; les cartes se redessinent quand des cibles sont notées. */
export function watchStrikes(actorClass: { prototype: object }): void {
  installStrikes(actorClass, onStruck);
  const hooks = Hooks as unknown as { on(name: string, callback: unknown): void };
  hooks.on(
    'updateChatMessage',
    (_: unknown, changes: { flags?: Record<string, { struck?: unknown } | undefined> }) => {
      if (!changes.flags?.[MODULE_ID]?.struck) return;
      for (const message of messages()) {
        if (cardOf(message)?.strikes) redraw(message);
      }
    },
  );
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  draw(message as unknown as CardMessage, html);
}
