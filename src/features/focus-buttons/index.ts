/**
 * Boutons de focus sur les cartes : +1 après une opportunité, −1 après une complication, −1, −2 ou −4 quand la carte a
 * un jet et des cibles (résister à l'influence ; −2 et −4 selon un réglage). Rien ne s'applique sans clic. Une infobulle
 * explique les symboles d'opportunité et de complication.
 */
import { MODULE_ID } from '../../constants';
import { determinedUsed } from '../conditions/determined';
import { logFeatureError } from '../log';
import { applyFocus, focusMode } from './focus';
import { explainPlot } from './plot-tooltips';
import { rolledOutcomes } from './rolls';

const SETTING = 'focusButtons';
const RESISTANCE = 'focusResistance';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.focusButtons': boolean;
    'cosmere-advanced-cards.focusResistance': boolean;
  }
}

function registerToggle(setting: typeof SETTING | typeof RESISTANCE): void {
  const key = `${MODULE_ID}.settings.${setting}`;
  game.settings!.register(MODULE_ID, setting, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
}

export function register(): void {
  registerToggle(SETTING);
  registerToggle(RESISTANCE);
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Les montants proposés pour cette carte, dans l'ordre d'affichage. */
function amounts(message: ChatMessage, html: HTMLElement): number[] {
  // Sans jet (*Move*, *Drop*…), rien à quoi résister (décision de l'humain, #191).
  if (!message.rolls.length) return [];
  const { opportunity, complication } = rolledOutcomes(message.rolls);
  const targets = message.getFlag('cosmere-rpg' as never, 'message.targets' as never);
  const targeted = Array.isArray(targets) && (targets as unknown[]).length > 0;
  // La section des dégâts du système a déjà son −1 (`card-damage-buttons.hbs:14`).
  const systemLoss = html.querySelector('[data-action="reduce-focus"]') !== null;

  const result: number[] = [];
  if (opportunity || determinedUsed(message)) result.push(1);
  if ((complication || targeted) && !systemLoss) result.push(-1);
  if (targeted && game.settings!.get(MODULE_ID, RESISTANCE)) result.push(-2, -4);
  return result;
}

/** « Perdre 1 focus (jeton sélectionné) » : l'effet, et à qui il va. */
function tooltip(delta: number): string {
  const key = `${MODULE_ID}.focusButtons`;
  return game.i18n!.format(`${key}.tooltip.${delta > 0 ? 'gain' : 'lose'}${Math.abs(delta)}`, {
    who: game.i18n!.localize(`${key}.who.${focusMode()}`),
  });
}

function button(message: ChatMessage, delta: number): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'focus';
  element.dataset.cacFocus = String(delta);
  element.dataset.tooltip = tooltip(delta);
  const sign = delta > 0 ? 'plus' : 'minus';
  element.innerHTML = `<i class="fa-solid fa-eye"></i><i class="fa-solid fa-${sign}"></i>${Math.abs(delta)}`;
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même hook que les boutons du système (`chat-message.ts:1160`) : un module peut refuser.
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call('cosmere-rpg.chatMessageInteract', message, event) === false) return;
    applyFocus(delta, event).catch((error: unknown) => logFeatureError(SETTING, error));
  });
  return element;
}

/**
 * La barre se range là où le système met les siens : dans la section des dégâts (sous ses boutons d'application), sinon
 * dans celle du test, sous le total. Un jet simple (`/r 1dp`) n'a pas de section : en fin de contenu.
 */
const PLACES = [
  '.chat-card-section.damage',
  '.chat-card-section.skill',
  '.chat-card',
  '.message-content',
];

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  if (!message.isContentVisible) return;
  explainPlot(html);
  const deltas = amounts(message, html);
  const parent = PLACES.map((place) => html.querySelector(place)).find((found) => found !== null);
  if (!deltas.length || !parent) return;

  // `apply-buttons` : le style des boutons du système (`style/chat/module.scss:694`).
  const bar = document.createElement('div');
  bar.className = 'apply-buttons cac-focus-buttons';
  bar.append(...deltas.map((delta) => button(message, delta)));
  parent.append(bar);
}
