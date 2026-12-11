/**
 * Boutons de focus sur les cartes : +1 après une opportunité, −1 après une complication, −1, −2 ou −4 quand la carte a
 * des cibles (résister à l'influence). Rien ne s'applique sans clic.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { applyFocus } from './focus';
import { rolledOutcomes } from './rolls';

const SETTING = 'focusButtons';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.focusButtons': boolean;
  }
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
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Les montants proposés pour cette carte, dans l'ordre d'affichage. */
function amounts(message: ChatMessage, html: HTMLElement): number[] {
  const { opportunity, complication } = rolledOutcomes(message.rolls);
  const targets = message.getFlag('cosmere-rpg' as never, 'message.targets' as never);
  const targeted = Array.isArray(targets) && (targets as unknown[]).length > 0;
  // La section des dégâts du système a déjà son −1 (`card-damage-buttons.hbs:14`).
  const systemLoss = html.querySelector('[data-action="reduce-focus"]') !== null;

  const result: number[] = [];
  if (opportunity) result.push(1);
  if ((complication || targeted) && !systemLoss) result.push(-1);
  if (targeted) result.push(-2, -4);
  return result;
}

function button(message: ChatMessage, delta: number): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'focus';
  element.dataset.cacFocus = String(delta);
  element.dataset.tooltip = `${MODULE_ID}.focusButtons.tooltip.${delta > 0 ? 'gain' : 'lose'}${Math.abs(delta)}`;
  const sign = delta > 0 ? 'plus' : 'minus';
  element.innerHTML = `<i class="fa-solid fa-eye"></i><i class="fa-solid fa-${sign}"></i>${Math.abs(delta)}`;
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même hook que les boutons du système (`chat-message.ts:1162`) : un module peut refuser.
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call('cosmere-rpg.chatMessageInteract', message, event) === false) return;
    applyFocus(delta, event).catch((error: unknown) => logFeatureError(SETTING, error));
  });
  return element;
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  if (!message.isContentVisible) return;
  const deltas = amounts(message, html);
  const parent = html.querySelector('.chat-card') ?? html.querySelector('.message-content');
  if (!deltas.length || !parent) return;

  // `apply-buttons` : le style des boutons du système (`style/chat/module.scss:694`).
  const bar = document.createElement('div');
  bar.className = 'apply-buttons cac-focus-buttons';
  bar.append(...deltas.map((delta) => button(message, delta)));
  parent.append(bar);
}
