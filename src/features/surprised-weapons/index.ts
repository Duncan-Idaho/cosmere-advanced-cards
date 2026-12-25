/**
 * *Surprised* au début d'une scène (#84) : les armes ne sont pas dégainées. Au lancement de la rencontre, chez le MJ actif
 * et après les règles du socle (le *Surprised* d'une blessure est alors en place), les armes tenues en main d'un personnage joueur surpris sont rangées (`system.equipped`
 * du système 3.1.2, `equippable.ts`), ou un message le rappelle, ou rien. Un *Surprised* reçu ensuite n'y touche pas.
 * Les adversaires n'ont souvent que des actions, pas d'armes équipées : rappel seulement.
 * L'investiture de départ est traitée dans le module des sphères.
 */
import { ces, onceCesReady } from '../../ces';
import { MODULE_ID } from '../../constants';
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
  items: Iterable<Weapon>;
}

interface Combat {
  id: string;
  combatants: Iterable<{ actor: Actor | null }>;
}

const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.${SETTING}.${key}`, data);

const mode = (): Mode => game.settings!.get(MODULE_ID, SETTING);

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
}

/** Au chargement du script : le socle joue ce travail dans sa file, chez le MJ actif. */
export function onCombatStart(): void {
  onceCesReady(({ turns }) => {
    turns.on('combatStart', `${MODULE_ID}.${SETTING}`, async ({ combat: id }) => {
      const { combats } = game as unknown as { combats: { get(id: string): Combat | undefined } };
      const combat = combats.get(id);
      if (combat && isActive()) await start(combat);
    });
  });
}

export function isActive(): boolean {
  return mode() !== 'none';
}

/** Aucune section de carte. */
export function onRenderCard(): void {}

async function start(combat: Combat): Promise<void> {
  // Plusieurs combattants peuvent partager un acteur (jetons liés).
  const actors = new Map<string, Actor>();
  for (const { actor } of combat.combatants)
    if (actor && ces().states.has(actor, 'surprised')) actors.set(actor.uuid, actor);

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
