/**
 * Jet d'effet depuis la carte de blessure (système 3.1.2, `actor.ts`, `rollInjury` : message de type `injury`), puis
 * pose de l'état tiré. Rien ne s'applique sans clic, et l'effet peut toujours être choisi à la main.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '..';
import { EFFECTS_TABLE_ID, EFFECTS_TABLE_UUID, injuryState, type InjuryState } from './effects';

const SETTING = 'injuryEffect';
/** Drapeau du message du jet d'effet : la carte de blessure d'origine et le tirage. */
const EFFECT = 'injuryEffect';
/** Drapeau du même message : l'état a été posé. */
const APPLIED = 'injuryEffectApplied';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.injuryEffect': boolean;
  }
}

interface Effect {
  isCondition?: boolean;
  stacks: number;
  statuses: Set<string>;
  update(data: Record<string, number>): Promise<unknown>;
}

interface Actor {
  isOwner: boolean;
  appliedEffects: Effect[];
  toggleStatusEffect(status: string, options: { active: boolean }): Promise<unknown>;
}

interface Mark {
  source: string;
  table: string;
  total: number;
}

interface Message {
  id: string;
  isAuthor: boolean;
  isContentVisible: boolean;
  actorSource: Actor | null;
  speaker: object;
  whisper: string[];
  blind: boolean;
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

/** Non décrit par les types de Foundry. */
interface ChatLog {
  updateMessage(message: Message): Promise<unknown>;
}

interface Table {
  draw(options: { displayChat: false }): Promise<{
    roll: { total: number };
    results: { description?: string; text?: string }[];
  }>;
}

/** Les cartes dont le jet ou la pose est en cours sur ce client. */
const busy = new Set<string>();

const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.${SETTING}.${key}`, data);

const messages = () =>
  game.messages as unknown as Iterable<Message> & { get(id: string): Message | undefined };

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

  // Le bouton de la carte de blessure dépend de l'existence du jet : on la redessine quand il arrive ou disparaît.
  const hooks = Hooks as unknown as {
    on(name: string, callback: (message: Message) => void): void;
  };
  for (const hook of ['createChatMessage', 'deleteChatMessage']) {
    hooks.on(hook, (message) => {
      const mark = markOf(message);
      const source = mark && messages().get(mark.source);
      if (source) void (ui.chat as unknown as ChatLog).updateMessage(source);
    });
  }
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(chatMessage: ChatMessage, html: HTMLElement): void {
  const message = chatMessage as unknown as Message;
  if (!message.isContentVisible) return;
  const mark = markOf(message);
  if (mark) addStateButton(message, mark, html);
  else addRollButton(message, html);
}

const markOf = (message: Message) => message.getFlag(MODULE_ID, EFFECT) as Mark | undefined;

const rolled = (source: Message) => [...messages()].some((m) => markOf(m)?.source === source.id);

/** La carte de blessure, sauf la mort. */
function isWound(message: Message): boolean {
  const details = message.getFlag('cosmere-rpg', 'injury.details') as
    { flags?: Record<string, { 'injury-data'?: { type?: string } }> } | undefined;
  return !!details && details.flags?.['cosmere-rpg']?.['injury-data']?.type !== 'death';
}

function button(className: string, icon: string, label: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  const i = document.createElement('i');
  i.className = `fa-solid ${icon}`;
  element.append(i, ` ${label}`);
  return element;
}

/** Ajoute à la carte, avant la section des cibles s'il y en a une. */
function append(html: HTMLElement, element: HTMLElement): void {
  const card = html.querySelector('.chat-card');
  if (card) card.insertBefore(element, card.querySelector(':scope > .chat-card-tray'));
  else html.querySelector('.message-content')?.append(element);
}

/** Un clic à la fois par carte ; les erreurs préviennent sans remonter. */
function onClick(element: HTMLButtonElement, id: string, action: () => Promise<void>): void {
  element.disabled = busy.has(id);
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy.has(id)) return;
    busy.add(id);
    element.disabled = true;
    void action()
      .catch((error: unknown) => {
        logFeatureError(SETTING, error);
        ui.notifications!.warn(text('failed'));
      })
      .finally(() => {
        busy.delete(id);
        element.disabled = false;
      });
  });
}

function addRollButton(message: Message, html: HTMLElement): void {
  if (!isWound(message) || !message.actorSource?.isOwner || rolled(message)) return;
  const element = button('cac-injury-roll', 'fa-dice-d8', text('roll'));
  onClick(element, message.id, () => rollEffect(message));
  append(html, element);
}

async function rollEffect(source: Message): Promise<void> {
  const table = (await fromUuid(EFFECTS_TABLE_UUID as never)) as unknown as Table | null;
  if (!table) return void ui.notifications!.warn(text('noTable'));
  // Un autre client a pu le lancer depuis l'affichage de la carte.
  if (rolled(source)) return;

  const { roll, results } = await table.draw({ displayChat: false });
  const description = results[0]?.description ?? results[0]?.text ?? '';
  const mark: Mark = { source: source.id, table: EFFECTS_TABLE_ID, total: roll.total };
  // La visibilité est celle de la carte de blessure, pas le mode de jet du client.
  await ChatMessage.create({
    speaker: source.speaker,
    whisper: [...source.whisper],
    blind: source.blind,
    flavor: `<strong>${text('title')}</strong>${description ? `<p>${description}</p>` : ''}`,
    rolls: [roll],
    flags: { [MODULE_ID]: { [EFFECT]: mark } },
  } as never);
}

function stateLabel({ status, stacks }: InjuryState): string {
  const { statuses } = (
    CONFIG as unknown as { COSMERE: { statuses: Record<string, { label: string }> } }
  ).COSMERE;
  const label = game.i18n!.localize(statuses[status]!.label);
  return stacks ? `${label} (-${stacks})` : label;
}

function addStateButton(message: Message, mark: Mark, html: HTMLElement): void {
  const state = injuryState(mark.table, mark.total);
  const actor = message.actorSource;
  if (!state || !actor) return;

  if (message.getFlag(MODULE_ID, APPLIED)) {
    const done = document.createElement('p');
    done.className = 'cac-injury-applied';
    done.textContent = text('applied', { state: stateLabel(state) });
    append(html, done);
    return;
  }
  // La pose s'inscrit dans le message : réservée à qui peut écrire l'acteur et le message.
  if (!actor.isOwner || !(message.isAuthor || game.user!.isGM)) return;
  const element = button(
    'cac-injury-apply',
    'fa-heart-crack',
    text('apply', { state: stateLabel(state) }),
  );
  onClick(element, message.id, () => applyState(message, actor, state));
  append(html, element);
}

async function applyState(message: Message, actor: Actor, state: InjuryState): Promise<void> {
  // Un autre client a pu le poser depuis l'affichage de la carte.
  if (message.getFlag(MODULE_ID, APPLIED)) return;
  const { status, stacks } = state;
  const present = () =>
    actor.appliedEffects.find((effect) => effect.isCondition && effect.statuses.has(status));

  const existing = present();
  if (stacks && existing) {
    await existing.update({ 'system.stacks': existing.stacks + stacks });
  } else {
    const created = await actor.toggleStatusEffect(status, { active: true });
    // Immunité : le système a déjà prévenu, rien n'est posé.
    if (created === false) return;
    if (stacks && stacks > 1) {
      const effect = typeof created === 'object' ? (created as Effect) : present();
      await effect?.update({ 'system.stacks': stacks });
    }
  }
  await message.setFlag(MODULE_ID, APPLIED, true);
}
