import { MODULE_ID } from '../../constants';

/**
 * Ouvre la section « Targets » des cartes de jet, selon le choix du MJ. Gabarit du système 3.1.2 :
 * `src/templates/chat/card-tray-targets.hbs` ; son clic (`chat-message.ts:1080-1093`) bascule `expanded`.
 */
const SETTING = 'expandTargets';

type ExpandTargets = 'gm' | 'all' | 'none';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.expandTargets': ExpandTargets;
  }
}

export function register(): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: String,
    choices: {
      gm: `${key}.choices.gm`,
      all: `${key}.choices.all`,
      none: `${key}.choices.none`,
    },
    default: 'gm',
  });
}

export function isActive(): boolean {
  const mode = game.settings!.get(MODULE_ID, SETTING);
  return mode === 'all' || (mode === 'gm' && game.user!.isGM);
}

export function onRenderCard(_message: ChatMessage, html: HTMLElement): void {
  for (const tray of html.querySelectorAll('.chat-card-tray.collapsible')) {
    if (tray.querySelector('.target-list')) tray.classList.add('expanded');
  }
}
