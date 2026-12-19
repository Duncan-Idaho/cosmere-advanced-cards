/**
 * Une icône dans l'encart du total relance le seul dé d'intrigue (talent Opportunist, par exemple). Comme les icônes
 * d'avantage et de désavantage du système, elle paraît au survol de la carte, mais n'en dépend pas. Aucune condition de
 * talent ni de nombre d'usages : la table sait qui peut s'en servir. Seuls l'auteur du message et le MJ la voient, les
 * seuls que Foundry laisse modifier un message.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { hasPlotDie, rerollPlotDie } from './reroll';

const SETTING = 'plotReroll';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.plotReroll': boolean;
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

function button(message: ChatMessage): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.dataset.cacRerollPlot = '';
  element.className = 'cac-reroll-plot';
  element.dataset.tooltip = `${MODULE_ID}.plotReroll.tooltip`;
  element.ariaLabel = game.i18n!.localize(`${MODULE_ID}.plotReroll.label`);
  // Un carré (le dé d'intrigue) et la flèche de relance dedans.
  element.innerHTML = '<i class="fa-regular fa-square"></i><i class="fa-solid fa-rotate"></i>';
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même hook que les boutons du système (`chat-message.ts:1162`) : un module peut refuser.
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call('cosmere-rpg.chatMessageInteract', message, event) === false) return;
    // La carte est redessinée après la mise à jour ; d'ici là, un second clic ne relance pas.
    element.disabled = true;
    rerollPlotDie(message)
      .catch((error: unknown) => logFeatureError(SETTING, error))
      .finally(() => (element.disabled = false));
  });
  return element;
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  if (!message.isContentVisible || !(game.user!.isGM || message.isAuthor)) return;
  if (!hasPlotDie(message.rolls)) return;

  // Dans l'encart du total retenu du test ; un jet simple (`/r 1dp`) n'a pas de section : celui de son dernier jet.
  // Hors de l'encart des icônes du système, qu'il masque quand le d20 a déjà l'avantage ou le désavantage.
  const rolls = html.querySelector('.chat-card-section.skill') ?? html;
  const total = [...rolls.querySelectorAll('.dice-total:not(.ignored)')].at(-1);
  total?.classList.add('cac-has-reroll');
  total?.append(button(message));
}
