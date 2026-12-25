/**
 * Santé à 0 (#53, #54) : la carte du personnage joueur, avec « Unconscious » et le jet de blessure ; celle du PNJ, pour
 * le MJ seul, avec « Vaincu » en plus. « Unconscious » joue la règle du socle.
 */
import { followActors } from '../../cards';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { CARD_FLAG, drawCard } from './card';
import { detectFall, detectHit, rememberHealth } from './detect';
import { restrictMessages } from './gm-only';
import { SYSTEM_ID, type FallActor, type FallMessage } from './system';

const SETTING = 'zeroHealth';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.zeroHealth': boolean;
  }
}

type On = (hook: string, callback: (...args: never[]) => void) => void;

const report = (error: unknown) => logFeatureError(SETTING, error);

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

  const on = Hooks.on.bind(Hooks) as unknown as On;
  on('preUpdateActor', (actor: FallActor, _changes: object, options: object) => {
    if (isActive()) rememberHealth(actor, options);
  });
  on('updateActor', (actor: FallActor, _changes: object, options: object, userId: string) => {
    if (isActive()) void detectFall(actor, options, userId).catch(report);
  });
  on(`${SYSTEM_ID}.applyDamage`, (actor: FallActor, damage: never) => {
    if (isActive()) void detectHit(actor, damage).catch(report);
  });
  restrictMessages();
  followActors([CARD_FLAG], isActive);
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  drawCard(message as unknown as FallMessage, html);
}
