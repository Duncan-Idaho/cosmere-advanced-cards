/**
 * Mode de jet de la fenêtre de jet du système (#78). Le champ du mode y est en commentaire (`roll-configuration.hbs`) :
 * la fenêtre rend toujours `publicroll` (`roll-configuration.ts:221` et `attack-configuration.ts:294`, système 3.1.2),
 * et le jet devient public quel que soit le mode choisi en bas du chat. On rend au jet le mode que la fenêtre avait
 * reçu par défaut (un mode explicite, sinon celui du jeu), quand elle n'a rendu que son repli. Avec le système porté
 * en V14, la fenêtre ne reçoit aucun défaut : le mode du chat est lu ici.
 */
import { MODULE_ID } from '../../constants';
import { wrap } from '../../wrap';

const SETTING = 'dialogRollMode';
const FALLBACK = 'publicroll';
const SYSTEM_ID = 'cosmere-rpg';
const PRE_ATTACK = `${SYSTEM_ID}.preAttackRollConfiguration`;
const ATTACK = `${SYSTEM_ID}.attackRollConfiguration`;

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.dialogRollMode': boolean;
  }
}

/**
 * Le mode à garder : le repli de la fenêtre cède la place au mode demandé avant elle. Un autre mode rendu par la
 * fenêtre (un champ rétabli par le système) est un choix, il reste.
 */
export function modeToKeep(
  chosen: string | undefined,
  wanted: string | undefined,
): string | undefined {
  return chosen === FALLBACK && wanted && wanted !== FALLBACK ? wanted : chosen;
}

/** V14 : modes de message du chat, et leur nom d'avant, le seul que les jets du système connaissent. */
const MESSAGE_MODES: Record<string, string> = {
  public: 'publicroll',
  gm: 'gmroll',
  blind: 'blindroll',
  self: 'selfroll',
};

function currentMode(): string | undefined {
  const settings = game.settings as unknown as {
    settings?: Map<string, unknown>;
    get(module: string, key: string): string | undefined;
  };
  // `core.rollMode` est déprécié en V14 (`client/game.mjs:1236`).
  if (!settings.settings?.has('core.messageMode')) return settings.get('core', 'rollMode');
  const mode = settings.get('core', 'messageMode');
  return mode && (MESSAGE_MODES[mode] ?? mode);
}

interface AttackOptions {
  rollMode?: string;
}

interface DialogData {
  defaultRollMode?: string | null;
}

interface DialogRoll {
  options: { rollMode?: string };
}

type On = (hook: string, callback: (options: AttackOptions) => void) => void;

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

  // Attaque : la fenêtre est ouverte par l'objet, entre ces deux hooks (`item.ts:1095-1157`).
  const asked = new WeakMap<object, string | undefined>();
  const on = Hooks.on.bind(Hooks) as unknown as On;
  on(PRE_ATTACK, (options) => {
    if (isActive()) asked.set(options, options.rollMode ?? currentMode());
  });
  on(ATTACK, (options) => {
    if (!asked.has(options)) return;
    options.rollMode = modeToKeep(options.rollMode, asked.get(options));
    asked.delete(options);
  });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Rien à ajouter aux cartes : la fonction agit au jet. */
export function onRenderCard(): void {}

/** Test de compétence et autres jets d20 : enrobe `D20Roll#configureDialog` (`d20-roll.ts`), au hook `setup`. */
export function wrapConfigureDialog(rollClasses: readonly { prototype: object }[]): void {
  const index = rollClasses.findIndex((type) => 'hasRolledOpportunity' in type.prototype);
  const prototype = rollClasses[index]?.prototype;
  if (!prototype) throw new Error('classe D20Roll du système introuvable');
  const done = wrap<DialogRoll>(
    prototype,
    `CONFIG.Dice.rolls.${index}.prototype`,
    'configureDialog',
    async function (original, data) {
      const roll = (await original(data)) as DialogRoll | null;
      if (roll && isActive()) {
        roll.options.rollMode = modeToKeep(
          roll.options.rollMode,
          (data as DialogData).defaultRollMode ?? currentMode(),
        );
      }
      return roll;
    },
  );
  if (!done) throw new Error('configureDialog introuvable');
}
