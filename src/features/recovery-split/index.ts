/**
 * Fenêtre « santé / focus » sous le jet de récupération de *Recover* et du repos court (système 3.1.2).
 *
 * - *Recover* : carte d'action avec un jet de soin ; le système ne soigne que par les boutons d'application
 *   (`chat-message.ts:365-369`), retirés ici pour ne pas soigner deux fois.
 * - Repos court : le jet part sans rien appliquer ni marquer son message (`actor.ts:1243-1265`) ; le hook
 *   `shortRestRecoveryRoll`, qui précède le message, inscrit l'acteur dans les options du jet.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '..';
import { adjustSplit, defaultSplit, rooms, type Recovering, type Side, type Split } from './split';

const SETTING = 'recoverySplit';
/** Drapeau du message : la répartition appliquée. */
const APPLIED = 'recovery';
const SIDES = ['hea', 'foc'] as const;

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.recoverySplit': boolean;
  }
}

interface Actor extends Recovering {
  uuid: string;
  isOwner: boolean;
  update(data: Record<string, number>): Promise<unknown>;
}

interface Roll {
  total?: number;
  options: Record<string, unknown>;
}

interface Message {
  isAuthor: boolean;
  isContentVisible: boolean;
  rolls: Roll[];
  damageRolls?: Roll[];
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

interface Recovery {
  actor: Actor;
  total: number;
  /** La carte du système a ses propres boutons de soin. */
  isAction: boolean;
}

/**
 * Les fenêtres affichées et de quoi les rafraîchir. La liste évite de les chercher dans le `document` : en V14, un
 * journal détaché vit dans celui d'une autre fenêtre.
 */
const panels = new Set<WeakRef<Element>>();
const refreshers = new WeakMap<Element, { actor: Actor; refresh(): void }>();
/** Les messages dont la répartition est en cours d'application, quel que soit l'exemplaire de la carte. */
const applying = new WeakSet<Message>();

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

  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };
  hooks.on('cosmere-rpg.shortRestRecoveryRoll', (roll: Roll, actor: Actor) => {
    roll.options[MODULE_ID] = { actor: actor.uuid };
  });
  hooks.on('updateActor', (actor: Actor) => {
    for (const ref of panels) {
      const element = ref.deref();
      if (!element) {
        panels.delete(ref);
        continue;
      }
      const panel = refreshers.get(element);
      if (panel?.actor.uuid === actor.uuid) panel.refresh();
    }
  });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(chatMessage: ChatMessage, html: HTMLElement): void {
  const message = chatMessage as unknown as Message;
  if (!message.isContentVisible) return;
  const recovery = findRecovery(message);
  if (!recovery) return;

  if (recovery.isAction) {
    for (const buttons of html.querySelectorAll('.apply-buttons:not(.cac-focus-buttons)'))
      buttons.remove();
  }

  const applied = message.getFlag(MODULE_ID, APPLIED) as Split | undefined;
  let panel: HTMLElement;
  if (applied) {
    panel = document.createElement('div');
    panel.textContent = game.i18n!.format(`${MODULE_ID}.recoverySplit.applied`, {
      hea: String(applied.hea),
      foc: String(applied.foc),
    });
  } else {
    // La répartition s'inscrit dans le message : réservée à qui peut écrire l'acteur et le message.
    if (!recovery.actor.isOwner || !(message.isAuthor || game.user!.isGM)) return;
    panel = splitPanel(message, recovery);
  }
  panel.classList.add('cac-recovery');

  const section = html.querySelector('.chat-card-section.damage');
  if (section) section.after(panel);
  else html.querySelector('.message-content')?.append(panel);
}

function findRecovery(message: Message): Recovery | null {
  const itemUuid = message.getFlag('cosmere-rpg', 'message.item') as string | undefined;
  if (itemUuid) {
    // Imbriqué dans un paquet, il ne se lit pas ici : `null` sans erreur, ce n'est pas le *Recover* d'un personnage.
    const item = fromUuidSync(itemUuid as never, { strict: false }) as unknown as {
      system?: { id?: string };
      actor?: Actor | null;
    } | null;
    if (item?.system?.id !== 'recover' || !item.actor) return null;
    return recoveryOf(item.actor, message.damageRolls ?? [], true);
  }

  const roll = message.rolls[0];
  const mark = roll?.options[MODULE_ID] as { actor: string } | undefined;
  if (!roll || !mark) return null;
  const actor = fromUuidSync(mark.actor as never) as unknown as Actor | null;
  return actor && recoveryOf(actor, [roll], false);
}

function recoveryOf(actor: Actor, rolls: Roll[], isAction: boolean): Recovery | null {
  const total = rolls.reduce((sum, roll) => sum + (roll.total ?? 0), 0);
  return total > 0 ? { actor, total, isAction } : null;
}

function splitPanel(message: Message, { actor, total }: Recovery): HTMLElement {
  const text = (key: string, data?: Record<string, string>) =>
    game.i18n!.format(`${MODULE_ID}.recoverySplit.${key}`, data);

  const panel = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = text('title', { total: String(total) });
  panel.append(title);

  const fields = {} as Record<Side, { label: HTMLElement; input: HTMLInputElement }>;
  for (const side of SIDES) {
    const row = document.createElement('label');
    const label = document.createElement('span');
    const input = document.createElement('input');
    Object.assign(input, { type: 'number', name: side, min: '0', step: '1' });
    row.append(label, input);
    panel.append(row);
    fields[side] = { label, input };
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text('apply');
  panel.append(button);

  /** La dernière saisie, gardée quand l'acteur change. */
  let typed: { side: Side; value: number } | undefined;
  const current = (): Split =>
    typed
      ? adjustSplit(total, rooms(actor), typed.side, typed.value)
      : defaultSplit(total, rooms(actor));

  const refresh = () => {
    const split = current();
    const room = rooms(actor);
    for (const side of SIDES) {
      const { value, max } = actor.system.resources[side];
      const name = text(side === 'hea' ? 'health' : 'focus');
      fields[side].label.textContent = `${name} (${value}/${max.value})`;
      fields[side].input.max = String(Math.min(total, room[side]));
      fields[side].input.value = String(split[side]);
    }
    button.disabled = split.hea + split.foc === 0 || applying.has(message);
  };

  for (const side of SIDES) {
    fields[side].input.addEventListener('change', () => {
      typed = { side, value: fields[side].input.valueAsNumber };
      refresh();
    });
  }

  button.addEventListener('click', () => {
    if (applying.has(message)) return;
    applying.add(message);
    button.disabled = true;
    // Ce qui est affiché, borné par les valeurs du moment.
    const room = rooms(actor);
    const shown = (side: Side) => Math.min(Number(fields[side].input.value), room[side]);
    void apply(message, actor, { hea: shown('hea'), foc: shown('foc') })
      .catch((error: unknown) => {
        logFeatureError(SETTING, error);
        ui.notifications!.warn(text('denied'));
      })
      .finally(() => {
        applying.delete(message);
        refresh();
      });
  });

  panels.add(new WeakRef(panel));
  refreshers.set(panel, { actor, refresh });
  refresh();
  return panel;
}

async function apply(message: Message, actor: Actor, split: Split): Promise<void> {
  // Un autre client a pu l'appliquer depuis l'affichage de la carte.
  if (message.getFlag(MODULE_ID, APPLIED)) return;
  const { hea, foc } = actor.system.resources;
  await actor.update({
    'system.resources.hea.value': hea.value + split.hea,
    'system.resources.foc.value': foc.value + split.foc,
  });
  await message.setFlag(MODULE_ID, APPLIED, split);
}
