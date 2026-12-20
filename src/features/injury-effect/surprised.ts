/**
 * *Surprised* venu d'une blessure, au choix de la table : tant que dure la blessure, ou au début de chaque combat
 * jusqu'à la fin du premier tour. Dans le second cas, l'effet de la blessure reste désactivé hors de ces moments.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';

const SETTING = 'injurySurprised';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.injurySurprised': 'injury' | 'combat';
  }
}

interface Effect {
  disabled: boolean;
  statuses: Set<string>;
  update(data: { disabled: boolean }): Promise<unknown>;
}

interface Actor {
  uuid: string;
  items: Iterable<{ type: string; effects: Iterable<Effect> }>;
}

interface Combat {
  started: boolean;
  combatants: Iterable<{ id: string; actor: Actor | null }> & {
    get(id: string): { actor: Actor | null } | undefined;
  };
}

interface Turn {
  round: number | null;
  combatantId: string | null;
}

interface World {
  users: { activeGM: { isSelf: boolean } | null };
  actors: Iterable<Actor>;
  scenes: Iterable<{ tokens: Iterable<{ actorLink: boolean; actor: Actor | null }> }>;
  combats: Iterable<Combat>;
}

const world = () => game as unknown as World;

const atCombat = () => game.settings!.get(MODULE_ID, SETTING) === 'combat';

/** Un seul client écrit : le MJ actif. */
const writes = () => !!world().users.activeGM?.isSelf;

/**
 * Active ou désactive les *Surprised* portés par les blessures d'un personnage, d'où qu'ils viennent : posés par la
 * flèche, avant ce réglage, ou à la main.
 */
async function setSurprised(actor: Actor | null | undefined, active: boolean): Promise<void> {
  for (const item of actor?.items ?? []) {
    if (item.type !== 'injury') continue;
    for (const effect of item.effects) {
      if (effect.statuses.has('surprised') && effect.disabled === active) {
        await effect.update({ disabled: !active });
      }
    }
  }
}

const run = (work: Promise<unknown>) =>
  void work.catch((error: unknown) => logFeatureError(SETTING, error));

const fighters = (combat: Combat) => [...combat.combatants].map((combatant) => combatant.actor);

async function setAll(actors: (Actor | null)[], active: boolean): Promise<void> {
  for (const actor of actors) await setSurprised(actor, active);
}

/** Un effet à créer est-il désactivé ? Oui en mode combat, sauf pour qui attend un combat pas encore commencé. */
export const startsDisabled = (actor: { uuid: string }) =>
  atCombat() &&
  ![...world().combats].some(
    (combat) => !combat.started && fighters(combat).some((other) => other?.uuid === actor.uuid),
  );

export function register(): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: String,
    choices: { injury: `${key}.choices.injury`, combat: `${key}.choices.combat` },
    default: 'injury',
    // Les blessures déjà là suivent le nouveau choix.
    onChange: () => {
      if (!writes()) return;
      const { actors, scenes } = world();
      const unlinked = [...scenes].flatMap((scene) =>
        [...scene.tokens].filter((token) => !token.actorLink).map((token) => token.actor),
      );
      run(setAll([...actors, ...unlinked], !atCombat()));
    },
  });

  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };
  const inCombatMode = () => atCombat() && writes();
  // Qui était déjà au combat quand le réglage ou la blessure l'a désactivé.
  hooks.on('combatStart', (combat: Combat) => {
    if (inCombatMode()) run(setAll(fighters(combat), true));
  });
  hooks.on('createCombatant', (combatant: { actor: Actor | null }) => {
    if (inCombatMode()) run(setSurprised(combatant.actor, true));
  });
  // Fin du tour (Advanced Encounters), ou du premier round quand les tours ne sont pas suivis.
  hooks.on('combatTurnChange', (combat: Combat, prior: Turn, current: Turn) => {
    if (!inCombatMode() || !prior.round) return;
    if ((current.round ?? 0) > prior.round) return run(setAll(fighters(combat), false));
    if (!prior.combatantId || prior.combatantId === current.combatantId) return;
    run(setSurprised(combat.combatants.get(prior.combatantId)?.actor, false));
  });
  hooks.on('deleteCombat', (combat: Combat) => {
    if (inCombatMode()) run(setAll(fighters(combat), false));
  });
}
