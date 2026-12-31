/**
 * Infusions (#166) : la carte d'une action qui infuse permet de choisir ce qui l'est, de demander l'accord, de refuser,
 * puis de changer l'objet ; puis les cartes au fil des tours (`turn.ts`). Le socle tient les règles, les points et la pose.
 */
import { followActors, type CardMessage } from '../../cards';
import { onCes } from '../../ces';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { onStrike } from '../rule-cards/strikes';
import { drawBroken, BROKEN_FLAG, onBroken } from './broken';
import { drawBinding, HIT_FLAG, noteHit } from './binding';
import { acceptAlone, drawCard, FLAG, onInfusionChange, onPlace } from './card';
import { drawDecoys, keepSecret } from './figure';
import { drawHeal, HEAL_FLAG, onHeal } from './heal';
import { drawParry, noteDamage, onParried, watchParries } from './parry';
import { drawTurnCard, onEnd, onTurn, onUpkeep, TURN_FLAG } from './turn';
import { drawZone, onZone, ZONE_FLAG } from './zone';

const SETTING = 'infusions';
const REINFUSE_ON_HIT = 'bindingReinfuse';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.infusions': boolean;
    'cosmere-advanced-cards.bindingReinfuse': boolean;
  }
}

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
  const reinfuse = `${MODULE_ID}.settings.${REINFUSE_ON_HIT}`;
  game.settings!.register(MODULE_ID, REINFUSE_ON_HIT, {
    name: `${reinfuse}.name`,
    hint: `${reinfuse}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  onStrike(async (message, target, strike) => {
    if (!isActive()) return;
    await noteDamage(message, target);
    if (strike === 'hit') await noteHit(message, target);
  });
  onCes('rule', (event) => {
    if (!isActive()) return;
    onPlace(event).catch(report);
    onUpkeep(event).catch(report);
    onHeal(event).catch(report);
    onZone(event).catch(report);
    onBroken(event).catch(report);
  });
  onCes('turn', (event) => {
    if (isActive()) onTurn(event).catch(report);
  });
  onCes('infusionChange', (change) => {
    if (!isActive()) return;
    onInfusionChange(change).catch(report);
    onEnd(change).catch(report);
  });
  const on = Hooks.on.bind(Hooks) as unknown as (
    hook: string,
    callback: (message: Parameters<typeof acceptAlone>[0], changes: Changes) => void,
  ) => void;
  on('createChatMessage', (message) => {
    if (isActive()) acceptAlone(message).catch(report);
  });
  on('updateChatMessage', (message, { flags }) => {
    if (isActive() && flags?.[MODULE_ID]?.[FLAG]) acceptAlone(message).catch(report);
  });
  const onActor = Hooks.on.bind(Hooks) as unknown as (
    hook: 'updateActor',
    callback: (
      actor: unknown,
      changes: Parameters<typeof onParried>[0],
      options: unknown,
      user: string,
    ) => void,
  ) => void;
  onActor('updateActor', (_actor, changes, _options, user) => {
    if (isActive()) onParried(changes, user).catch(report);
  });
  const onNew = Hooks.on.bind(Hooks) as unknown as (
    hook: 'preCreateChatMessage',
    callback: (message: Parameters<typeof keepSecret>[0]) => void,
  ) => void;
  onNew('preCreateChatMessage', (message) => {
    if (!isActive()) return;
    try {
      keepSecret(message);
    } catch (error) {
      report(error);
    }
  });
  watchParries(isActive);
  followActors([FLAG, TURN_FLAG, HIT_FLAG, HEAL_FLAG, ZONE_FLAG, BROKEN_FLAG], isActive);
}

interface Changes {
  flags?: Record<string, Record<string, unknown> | undefined>;
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  drawCard(message as unknown as CardMessage, html);
  drawTurnCard(message as unknown as CardMessage, html);
  drawHeal(message as unknown as CardMessage, html);
  drawZone(message as unknown as CardMessage, html);
  drawBroken(message as unknown as CardMessage, html);
  drawDecoys(message as unknown as Parameters<typeof drawDecoys>[0], html);
  drawParry(message as unknown as CardMessage, html);
  drawBinding(
    message as unknown as CardMessage,
    html,
    game.settings!.get(MODULE_ID, REINFUSE_ON_HIT),
  );
}
