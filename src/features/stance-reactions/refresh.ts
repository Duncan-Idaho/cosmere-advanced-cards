/**
 * Les boutons suivent l'état du moment : les dernières cartes d'attaque sont redessinées quand une posture ou les
 * réactions d'un combattant changent.
 */
import { cardTargets, type ReactionMessage } from './system';

const RECENT = 30;

let pending = false;

function redraw(): void {
  pending = false;
  const { messages } = game as unknown as { messages: { contents: ReactionMessage[] } };
  const { chat } = ui as unknown as { chat?: { updateMessage(message: unknown): unknown } };
  for (const message of messages.contents.slice(-RECENT)) {
    if (message.hasDamage && cardTargets(message).length) void chat?.updateMessage(message);
  }
}

function schedule(): void {
  if (pending) return;
  pending = true;
  setTimeout(redraw, 100);
}

type Changes = { flags?: Record<string, Record<string, unknown> | undefined> };

export function watchReactions(isActive: () => boolean): void {
  const on = Hooks.on.bind(Hooks) as unknown as (
    hook: string,
    callback: (...args: never[]) => void,
  ) => void;
  on('updateActor', (_actor: unknown, changes: Changes) => {
    const flags = changes.flags?.['cosmere-rpg'];
    if (flags && ('mode' in flags || 'mode.stance' in flags) && isActive()) schedule();
  });
  on('updateCombatant', (_combatant: unknown, changes: Changes) => {
    if (changes.flags?.['cosmere-advanced-encounters'] && isActive()) schedule();
  });
  on('deleteCombat', () => {
    if (isActive()) schedule();
  });
}
