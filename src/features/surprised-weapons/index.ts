/**
 * *Surprised* au début d'une scène (#84) : les armes ne sont pas dégainées. Au lancement de la rencontre (`combatStart`,
 * une seule fois, MJ actif), les armes tenues en main d'un personnage joueur surpris sont rangées (`system.equipped`
 * du système 3.1.2, `equippable.ts`), ou un message le rappelle, ou rien. Un *Surprised* reçu ensuite n'y touche pas.
 * Les adversaires n'ont souvent que des actions, pas d'armes équipées : rappel seulement.
 * L'investiture de départ est traitée dans le module des sphères.
 */
import { MODULE_ID } from '../../constants';
import { hasCondition } from '../conditions/state';
import { logFeatureError } from '../log';

const SETTING = 'surprisedWeapons';
type Mode = 'unequip' | 'remind' | 'none';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.surprisedWeapons': Mode;
  }
}

interface Weapon {
  type: string;
  name: string;
  system: { equipped?: boolean; alwaysEquipped?: boolean | null };
  update(data: Record<string, unknown>): Promise<unknown>;
}

interface Actor {
  uuid: string;
  id: string;
  name: string;
  type: string;
  statuses: Set<string>;
  appliedEffects: Iterable<{ statuses: Set<string>; system: { stacks?: number | null } }>;
  items: Iterable<Weapon & { effects?: Iterable<{ statuses: Set<string> }> }>;
}

interface Combat {
  id: string;
  combatants: Iterable<{ actor: Actor | null }>;
}

const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.${SETTING}.${key}`, data);

const mode = (): Mode => game.settings!.get(MODULE_ID, SETTING);

/** Les combats déjà traités sur ce client : une seule exécution par combat, même si le hook revient. */
const handled = new Set<string>();

export function register(): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: String,
    choices: {
      unequip: `${key}.choices.unequip`,
      remind: `${key}.choices.remind`,
      none: `${key}.choices.none`,
    },
    default: 'unequip',
  });
  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };
  hooks.on('combatStart', (combat: Combat) => {
    // Un seul client écrit : le MJ actif.
    if (
      !isActive() ||
      !(game as unknown as { users: { activeGM?: { isSelf: boolean } | null } }).users.activeGM
        ?.isSelf
    )
      return;
    if (handled.has(combat.id)) return;
    handled.add(combat.id);
    void start(combat).catch((error: unknown) => logFeatureError(SETTING, error));
  });
}

export function isActive(): boolean {
  return mode() !== 'none';
}

/** Aucune section de carte. */
export function onRenderCard(): void {}

/**
 * *Surprised* d'une blessure en mode « au début de chaque combat » : son effet est désactivé hors combat, et l'autre
 * fonction ne l'active qu'au même hook. On le compte donc même désactivé.
 */
function surprised(actor: Actor): boolean {
  if (hasCondition(actor, 'surprised')) return true;
  const inCombatMode =
    (game.settings!.get(MODULE_ID, 'injurySurprised') as unknown as string) === 'combat';
  if (!inCombatMode) return false;
  for (const item of actor.items) {
    if (item.type !== 'injury') continue;
    for (const effect of item.effects ?? []) if (effect.statuses.has('surprised')) return true;
  }
  return false;
}

async function start(combat: Combat): Promise<void> {
  // Plusieurs combattants peuvent partager un acteur (jetons liés).
  const actors = new Map<string, Actor>();
  for (const { actor } of combat.combatants)
    if (actor && surprised(actor)) actors.set(actor.uuid, actor);

  const lines: string[] = [];
  for (const actor of actors.values()) {
    try {
      const held =
        mode() === 'unequip' && actor.type === 'character'
          ? [...actor.items].filter(
              (item) =>
                item.type === 'weapon' && item.system.equipped && !item.system.alwaysEquipped,
            )
          : [];
      for (const weapon of held) await weapon.update({ 'system.equipped': false });
      lines.push(
        held.length
          ? text('stowed', {
              name: actor.name,
              weapons: held.map((weapon) => weapon.name).join(', '),
            })
          : text('remind', { name: actor.name }),
      );
    } catch (error) {
      logFeatureError(SETTING, error);
    }
  }
  if (!lines.length) return;
  await ChatMessage.create({
    content: `<p><strong>${text('title')}</strong></p>${lines.map((line) => `<p>${line}</p>`).join('')}`,
    flags: { [MODULE_ID]: { [SETTING]: { combat: combat.id } } },
  } as never);
}
