/**
 * Les cartes des règles du socle (#137) : un bouton pour une règle en manuel, une phrase et parfois une annulation pour
 * ce qu'il a fait seul. L'annonce n'arrive que chez un client, celui qui joue la règle : c'est lui qui écrit la carte, et
 * qui la change quand la règle a été jouée. Il n'a pas toujours le droit de changer celle d'un autre.
 */
import { attackTotal, hitTargets, targetedDefense, type AttackMessage } from '../../attack-cards';
import {
  actorFromUuid,
  cardButton,
  cardContent,
  followActors,
  hasActiveGM,
  postCard,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, onCes, type RuleEvent, type RuleRequest, type UndoToken } from '../../ces';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { GM_ONLY_FLAG, hideFromPlayers } from '../zero-health/gm-only';
import { audienceOf, isAnnounced, isOffered, isReminder, isShown, linesOf, text } from './events';

const SETTING = 'ruleCards';
export const FLAG = 'ruleCard';
const CLASS = 'cac-rule-card';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.ruleCards': boolean;
  }
}

/** Ce que garde le message : de quoi jouer la règle, ou l'annuler, même après un rechargement. */
interface RuleCard {
  phase: 'due' | 'reminder' | 'done';
  request: RuleRequest;
  undo: UndoToken[];
}

interface StoredMessage extends CardMessage {
  update(changes: object): Promise<unknown>;
  canUserModify(user: unknown, action: 'update'): boolean;
}

const messages = () =>
  (game as unknown as { messages: { contents: (StoredMessage & AttackMessage)[] } }).messages
    .contents;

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

/** Chez le client qui joue la règle. */
export async function onRule(event: RuleEvent, ruleCards: boolean): Promise<void> {
  const { phase, request, undo } = event;
  const actor = actorFromUuid<EffectActor>(request.actor);
  if (!actor) return;
  const content = () => cardContent(CLASS, linesOf(event, actor));
  if (phase === 'done') {
    let updated = false;
    for (const message of waitingFor(request)) {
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
  const card: RuleCard = { phase: reminder ? 'reminder' : phase, request, undo };
  const { whisper, blind, gmOnly } = audienceOf(event, actor);
  const flags = { [FLAG]: card, ...(gmOnly && { [GM_ONLY_FLAG]: true }) };
  await postCard(actor, content(), whisper, flags, blind ? { blind } : {});
}

interface UsedItem {
  system: { description?: { value?: string } };
}

/**
 * La demande telle que le clic la joue : ce qui se pose « à la touche » ne vise que les cibles que la carte de l'action
 * touche. `null` : aucune.
 */
function requestAtClick(request: RuleRequest): RuleRequest | null {
  const { item: uuid, targets } = request.data;
  if (request.rule !== 'action.use' || typeof uuid !== 'string' || !Array.isArray(targets)) {
    return request;
  }
  const item = (
    globalThis as unknown as { fromUuidSync(uuid: string): UsedItem | null }
  ).fromUuidSync(uuid);
  const aimed =
    item &&
    ces()
      .catalog.find(item as never)
      ?.applies?.filter(({ target }) => target === 'targets');
  if (!aimed?.length || aimed.some(({ on }) => on !== 'hit')) return request;
  const attack = [...messages()]
    .reverse()
    .find(
      (message) =>
        message.getFlag('cosmere-rpg', 'message.item') === uuid && attackTotal(message) !== null,
    );
  if (!attack) return request;
  const defense = targetedDefense(item!.system.description?.value ?? '');
  const hit = hitTargets(attack, attackTotal(attack)!, defense).map((target) => target.uuid);
  const kept = targets.filter((target) => hit.includes(target as string));
  return kept.length ? { ...request, data: { ...request.data, targets: kept } } : null;
}

/** Rend vrai si la règle n'a pas été jouée : le bouton peut resservir. */
async function run(request: RuleRequest): Promise<boolean> {
  const warn = (key: string) => void ui.notifications!.warn(text(key));
  const wanted = requestAtClick(request);
  if (!wanted) {
    warn('noHit');
    return true;
  }
  if (await ces().rules.run(wanted)) return false;
  // Sans MJ, le socle ne joue que ce que les droits de qui clique permettent.
  warn(hasActiveGM() ? 'nothing' : 'noGm');
  return true;
}

interface EffectActor extends CardActor {
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  system?: { resources?: { hea?: { value: number } } };
  effects?: {
    get(id: string): { statuses: Set<string>; system: { stacks?: number | null } } | undefined;
  };
}

/** Une règle qui n'a plus lieu d'être : le personnage a repris conscience, ou est retombé. */
const isPending = (actor: EffectActor, { rule }: RuleRequest) =>
  rule !== 'health.recover' ||
  ((actor.system?.resources?.hea?.value ?? 0) > 0 && ces().states.has(actor, 'unconscious'));

/** L'état retiré est déjà revenu, ou son niveau. */
function isBack(actor: EffectActor, { effect }: UndoToken): boolean {
  const { _id, statuses, system } = effect as {
    _id: string;
    statuses?: string[];
    system?: { stacks?: number };
  };
  const current = actor.effects?.get(_id);
  if (!current || !(statuses ?? []).every((status) => current.statuses.has(status))) return false;
  return 'name' in effect || (current.system.stacks ?? 1) >= (system?.stacks ?? 1);
}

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
  const { phase, request, undo } = card;
  const actor = actorFromUuid<EffectActor>(request.actor);
  if (!actor?.isOwner) return;
  const shape = BUTTONS[request.rule];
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

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  draw(message as unknown as CardMessage, html);
}
