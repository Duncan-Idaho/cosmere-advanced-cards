/**
 * Les cartes suivent le personnage : elles sont redessinées quand sa santé, ses états, ses jets ou ses combattants
 * changent.
 */
import { MODULE_ID } from '../../constants';
import { CARD_FLAG, RECOVERY_FLAG } from './card';

const RECENT = 30;

let pending = false;

function redraw(): void {
  pending = false;
  const { messages } = game as unknown as {
    messages: { contents: { getFlag(scope: string, key: string): unknown }[] };
  };
  const { chat } = ui as unknown as { chat?: { updateMessage(message: unknown): unknown } };
  for (const message of messages.contents.slice(-RECENT)) {
    const ours = [CARD_FLAG, RECOVERY_FLAG].some((flag) => message.getFlag(MODULE_ID, flag));
    if (ours) void chat?.updateMessage(message);
  }
}

export function watchCards(isActive: () => boolean): void {
  const on = Hooks.on.bind(Hooks) as unknown as (hook: string, callback: () => void) => void;
  const schedule = () => {
    if (pending || !isActive()) return;
    pending = true;
    setTimeout(redraw, 100);
  };
  for (const hook of [
    'updateActor',
    'createActiveEffect',
    'updateActiveEffect',
    'deleteActiveEffect',
    'createCombatant',
    'updateCombatant',
    'deleteCombatant',
    'deleteCombat',
  ]) {
    on(hook, schedule);
  }
}
