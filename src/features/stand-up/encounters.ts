/**
 * Se relever par le fork d'Advanced Encounters (`canStandUp`, `standUp` et `getSpeed`, fork 1.3.1.19 au moins ; README
 * du fork, « Conditions, for other modules »).
 */
const ENCOUNTERS = 'cosmere-advanced-encounters';

interface StandUpApi {
  canStandUp(combatant: object): boolean;
  standUp(combatant: object): Promise<boolean>;
  getSpeed(combatant: object, mode: 'walk'): number | null;
}

interface Combat {
  started: boolean;
  getCombatantsByActor(actor: object): object[];
}

/** Les états qui interdisent tout déplacement, donc de se relever. */
const FORBIDDING = ['restrained', 'immobilized', 'unconscious'];

function standUpApi(): StandUpApi | null {
  const { modules } = game as unknown as {
    modules: { get(id: string): { active: boolean; api?: Partial<StandUpApi> } | undefined };
  };
  const module = modules.get(ENCOUNTERS);
  const api = module?.api;
  return module?.active &&
    typeof api?.canStandUp === 'function' &&
    typeof api.standUp === 'function' &&
    typeof api.getSpeed === 'function'
    ? (api as StandUpApi)
    : null;
}

/** Les combattants de l'acteur dans un combat démarré, celui qui est affiché d'abord. */
function combatantsOf(actor: object): object[] {
  const { combat, combats } = game as unknown as {
    combat?: Combat | null;
    combats?: Iterable<Combat>;
  };
  const found = [combat, ...(combats ?? [])].find(
    (one) => one?.started && one.getCombatantsByActor(actor).length,
  );
  return found ? found.getCombatantsByActor(actor) : [];
}

/**
 * `done` : le fork a fait son effet (ou dit lui-même pourquoi il ne le peut pas) ; `refused` : un état l'interdit ;
 * `absent` : sa règle ne s'applique pas (pas d'API, hors combat, ou « les états s'appliquent » coupé).
 */
export async function standUpByEncounters(actor: {
  statuses: Set<string>;
}): Promise<'done' | 'refused' | 'absent'> {
  const api = standUpApi();
  const combatants = api ? combatantsOf(actor) : [];
  if (!api || !combatants.length) return 'absent';
  const able = combatants.find((combatant) => api.canStandUp(combatant));
  if (able) {
    await api.standUp(able);
    return 'done';
  }
  // `canStandUp` ne dit pas pourquoi : une vitesse nulle sous l'un de ces états montre que la règle s'applique.
  const forbidden =
    FORBIDDING.some((status) => actor.statuses.has(status)) &&
    api.getSpeed(combatants[0]!, 'walk') === 0;
  return forbidden ? 'refused' : 'absent';
}
