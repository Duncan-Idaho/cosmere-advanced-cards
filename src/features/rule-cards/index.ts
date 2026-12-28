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

/** Chez le client qui joue la règle. */
export async function onRule(event: RuleEvent, ruleCards: boolean): Promise<void> {
  const { phase, request, undo } = event;
  const actor = actorFromUuid<EffectActor>(request.actor);
  if (!actor) return;
  const content = () => cardContent(CLASS, linesOf(event, actor));
  if (phase === 'done') {
    const waiting = waitingFor(request);
    // Une carte qui attend des dégâts sert encore pour les cibles suivantes.
    if (waiting.some((message) => cardOf(message)!.strikes)) return;
    let updated = false;
    for (const message of waiting) {
      if (!message.canUserModify(game.user, 'update')) {
        // La carte garde son texte, son bouton se grise ; ce qui a été fait est dit par une nouvelle carte.
        await actor.setFlag(MODULE_ID, playedKey(message), true);
        continue;
      }
      const card: RuleCard = { phase, request, undo };
      await message.update({ content: content(), flags: { [MODULE_ID]: { [FLAG]: card } } });
      updated = true;
    }
    if (updated) return;
  }
  const reminder = isReminder(event);
  const wanted = phase === 'done' ? isAnnounced(event) : reminder || isOffered(event);
  if (!wanted || !isShown(event, ruleCards)) return;
  const strikes = phase === 'due' && rule(request) ? strikeNeeded(itemOf(request)) : null;
  const card: RuleCard = {
    phase: reminder ? 'reminder' : phase,
    request,
    undo,
    ...(strikes && { strikes }),
  };
  const { whisper, blind, gmOnly } = audienceOf(event, actor);
  const flags = { [FLAG]: card, ...(gmOnly && { [GM_ONLY_FLAG]: true }) };
  await postCard(actor, content(), whisper, flags, blind ? { blind } : {});
}

const warn = (key: string) => void ui.notifications!.warn(text(key));

/** Rend vrai si la règle n'a pas été jouée : le bouton peut resservir. */
async function run(request: RuleRequest): Promise<boolean> {
  if (await ces().rules.run(request)) return false;
  // Sans MJ, le socle ne joue que ce que les droits de qui clique permettent.
  warn(hasActiveGM() ? 'nothing' : 'noGm');
  return true;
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

const BUTTONS: Partial<Record<RuleRequest['rule'], { icon: string; label: string }>> = {
  'health.recover': { icon: 'fa-bed', label: 'button.recover' },
  'injury.state': { icon: 'fa-user-injured', label: 'button.injury' },
  'life.return': { icon: 'fa-heart-pulse', label: 'button.life' },
  'action.use': { icon: 'fa-check', label: 'button.use' },
};

function draw(message: CardMessage, html: HTMLElement): void {
  if (hideFromPlayers(message, html)) return;
  const card = cardOf(message);
  const section = card && message.isContentVisible && html.querySelector(`.${CLASS}`);
  if (!section) return;
  const { phase, request, undo, strikes } = card;
  if (strikes) section.append(...struckLines(card));
  const actor = actorFromUuid<EffectActor>(request.actor);
  if (!actor?.isOwner) return;
  const shape = BUTTONS[request.rule];
  if (phase === 'due' && strikes) {
    if (game.settings!.get(MODULE_ID, AUTO)) return;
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
  if (phase === 'due' && shape) {
    section.append(
      cardButton(
        SETTING,
        message,
        { className: 'cac-rule-run', icon: shape.icon, label: text(shape.label) },
        !actor.getFlag(MODULE_ID, playedKey(message)) && isPending(actor, request),
        () => run(request),
      ),
    );
  }
  if (phase !== 'done' || !undo.length) return;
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
      const { chat } = ui as unknown as { chat?: { updateMessage(message: unknown): unknown } };
      for (const message of messages()) {
        if (cardOf(message)?.strikes) chat?.updateMessage(message);
      }
    },
  );
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  draw(message as unknown as CardMessage, html);
}
