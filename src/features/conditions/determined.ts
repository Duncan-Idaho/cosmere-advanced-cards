/**
 * *Determined* (#68) : la carte d'un test lancé avec l'état offre d'y ajouter une opportunité, contre le retrait de
 * l'état. Le module ne connaît pas la difficulté : le joueur juge si le test est raté. L'état au moment du jet est noté
 * dans les sources du jet ; l'opportunité prise, par un drapeau du message (les relances réécrivent les jets).
 */
import { ces } from '../../ces';
import { MODULE_ID } from '../../constants';
import { sourcesOf, type RollOptions } from '../../roll-sources/state';
import { logFeatureError } from '../log';

const STATUS = 'determined';
const FLAG = 'determined';

interface DeterminedActor {
  uuid: string;
  isOwner: boolean;
}

interface CardMessage {
  isContentVisible?: boolean;
  isAuthor?: boolean;
  rolls?: { options?: RollOptions }[];
  getFlag?(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

const conditionName = () => game.i18n!.localize('COSMERE.Status.Determined');

const text = (key: string) =>
  game.i18n!.format(`${MODULE_ID}.determined.${key}`, { name: conditionName() });

/** L'opportunité de *Determined* a été prise sur cette carte. */
export function determinedUsed(message: unknown): boolean {
  return (message as CardMessage).getFlag?.(MODULE_ID, FLAG) === true;
}

/** Retire l'état ; un effet porté par un objet, que le socle ne retire pas, est désactivé. */
async function removeCondition(actor: DeterminedActor): Promise<void> {
  const { states } = ces();
  const reason = { rule: MODULE_ID, label: conditionName() };
  for (const { active, removable, effect } of states.get(actor, STATUS).instances) {
    if (!active) continue;
    if (removable) await states.remove(actor, effect, { reason });
    else {
      const document = (await fromUuid(effect as never)) as unknown as {
        update(data: object): Promise<unknown>;
      } | null;
      await document?.update({ disabled: true });
    }
  }
}

/** Les acteurs dont l'état est en train d'être dépensé : deux cartes cliquées à la suite n'en tirent qu'une. */
const spending = new Set<string>();

async function spend(message: CardMessage, uuid: string): Promise<void> {
  if (determinedUsed(message) || spending.has(uuid)) return;
  spending.add(uuid);
  try {
    const { fromUuid } = globalThis as unknown as {
      fromUuid(uuid: string): Promise<DeterminedActor | null>;
    };
    const actor = await fromUuid(uuid);
    if (!actor || !ces().states.has(actor, STATUS)) {
      ui.notifications!.warn(text('gone'));
      return;
    }
    if (!actor.isOwner) {
      ui.notifications!.warn(text('notOwner'));
      return;
    }
    await removeCondition(actor);
    await message.setFlag(MODULE_ID, FLAG, true);
  } finally {
    spending.delete(uuid);
  }
}

/** L'opportunité ajoutée, montrée comme le système montre les siennes dans le total retenu du test. */
function markTotals(section: Element): void {
  for (const total of section.querySelectorAll('.dice-total:not(.ignored)')) {
    total.classList.remove('complication');
    total.classList.add('opportunity');
    const icon = document.createElement('span');
    icon.className = 'cosmere-icon opportunity cac-determined-icon';
    // Ajouté après le passage de `focus-buttons`, qui explique les symboles.
    if (game.settings!.get(MODULE_ID, 'focusButtons')) {
      icon.dataset.tooltip = `${MODULE_ID}.focusButtons.plot.opportunity`;
    }
    total.append(icon);
  }
}

function button(message: CardMessage, uuid: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.dataset.cacDetermined = '';
  element.className = 'cac-determined';
  element.dataset.tooltip = `${MODULE_ID}.determined.tooltip`;
  element.textContent = text('label');
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même hook que les boutons du système (`chat-message.ts:1160`) : un module peut refuser.
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call('cosmere-rpg.chatMessageInteract', message, event) === false) return;
    element.disabled = true;
    spend(message, uuid)
      .catch((error: unknown) => logFeatureError('conditions', error))
      .finally(() => (element.disabled = false));
  });
  return element;
}

export function showDetermined(card: unknown, html: HTMLElement): void {
  const message = card as CardMessage;
  if (message.isContentVisible === false) return;
  const uuid = (message.rolls ?? [])
    .flatMap((roll) => sourcesOf(roll.options ?? {}))
    .find((source) => source.determined)?.determined;
  const section =
    html.querySelector('.chat-card-section.skill') ?? html.querySelector('.chat-card');
  if (!uuid || !section) return;

  if (determinedUsed(message)) {
    markTotals(section);
    const done = document.createElement('p');
    done.className = 'cac-roll-source';
    done.textContent = text('done');
    section.append(done);
    return;
  }
  if (!(game.user!.isGM || message.isAuthor)) return;
  section.append(button(message, uuid));
}
