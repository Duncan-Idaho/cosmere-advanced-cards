/**
 * Les réactions d'Advanced Encounters, par son API (`getRemainingReactions` et `useReaction`, fork 1.3.1.9 au moins ;
 * README du fork). Sans l'API (amont, fork antérieur), hors combat ou sans module, rien n'est limité ni décompté : le
 * test de Vine se lance et la réaction se décompte à la main.
 */
const ENCOUNTERS = 'cosmere-advanced-encounters';

interface EncountersApi {
  getRemainingReactions(combatant: object): number | null;
  useReaction(combatant: object, reaction: { name: string }): Promise<boolean>;
}

interface EncounterCombat {
  started: boolean;
  getCombatantsByActor(actor: object): object[];
}

function encountersApi(): EncountersApi | null {
  const { modules } = game as unknown as {
    modules: { get(id: string): { active: boolean; api?: Partial<EncountersApi> } | undefined };
  };
  const module = modules.get(ENCOUNTERS);
  const api = module?.api;
  return module?.active &&
    typeof api?.getRemainingReactions === 'function' &&
    typeof api.useReaction === 'function'
    ? (api as EncountersApi)
    : null;
}

function combatantsOf(actor: object): object[] {
  const { combat } = game as unknown as { combat?: EncounterCombat | null };
  return combat?.started ? combat.getCombatantsByActor(actor) : [];
}

/** Vrai tant que le combattant n'a pas de décompte (`null`) : avant son premier tour, on ne sait pas. */
function hasReaction(api: EncountersApi, combatant: object): boolean {
  const remaining = api.getRemainingReactions(combatant);
  return remaining === null || remaining > 0;
}

export function reactionAvailable(actor: object): boolean {
  const api = encountersApi();
  const combatants = api ? combatantsOf(actor) : [];
  return !combatants.length || combatants.some((combatant) => hasReaction(api!, combatant));
}

export async function spendReaction(actor: object, name: string): Promise<void> {
  const api = encountersApi();
  if (!api) return;
  const combatant = combatantsOf(actor).find((one) => hasReaction(api, one));
  if (combatant) await api.useReaction(combatant, { name });
}
