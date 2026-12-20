/**
 * *Determined* (#68) : la carte d'un test lancé avec l'état offre d'y ajouter une opportunité, contre le retrait de
 * l'état. Le module ne connaît pas la difficulté : le joueur juge si le test est raté. L'état au moment du jet est noté
 * dans les sources du jet ; l'opportunité prise, par un drapeau du message (les relances réécrivent les jets).
 */
import { MODULE_ID } from '../../constants';
import type { RollContext, RollSource } from '../../roll-sources';
import { sourcesOf, type RollOptions } from '../../roll-sources/state';
import { logFeatureError } from '../log';
import { hasCondition } from './state';

const STATUS = 'determined';
const FLAG = 'determined';

interface StatusEffect {
  statuses: Set<string>;
  parent: unknown;
  delete(): Promise<unknown>;
  update(data: object): Promise<unknown>;
}

interface DeterminedActor {
  isOwner: boolean;
  statuses: Set<string>;
  appliedEffects: Iterable<StatusEffect>;
  toggleStatusEffect(status: string, options: { active: boolean }): Promise<unknown>;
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

export function determinedSources({ actor }: RollContext): RollSource[] {
  if (!hasCondition(actor, STATUS) || !actor.uuid) return [];
  return [{ name: conditionName(), determined: actor.uuid }];
}

/** L'opportunité de *Determined* a été prise sur cette carte. */
export function determinedUsed(message: unknown): boolean {
  return (message as CardMessage).getFlag?.(MODULE_ID, FLAG) === true;
}

/** Retire l'état comme la fiche ; un effet porté par un objet, hors d'atteinte du système, est désactivé. */
async function removeCondition(actor: DeterminedActor): Promise<void> {
  await actor.toggleStatusEffect(STATUS, { active: false });
  if (!actor.statuses.has(STATUS)) return;
  for (const effect of [...actor.appliedEffects]) {
    if (!effect.statuses.has(STATUS)) continue;
    if (effect.parent === actor) await effect.delete();
    else await effect.update({ disabled: true });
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
    if (!actor?.statuses.has(STATUS)) {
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
    // Même hook que les boutons du système (`chat-message.ts:1162`) : un module peut refuser.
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
