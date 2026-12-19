/**
 * Les réactions d'Advanced Encounters (fork 1.3.1.5), sans évolution de sa part : ses groupes de réactions sont lus
 * sur le combattant (`flags`), et la réaction de Vine, qui n'utilise aucun objet, est décomptée par
 * `combatant.useReaction`. Sans le module ou hors combat, rien n'est limité.
 */
const ENCOUNTERS = 'cosmere-advanced-encounters';

interface EncounterCombatant {
  getFlag(scope: string, key: string): unknown;
  useReaction?(reaction: object): Promise<unknown>;
}

interface EncounterCombat {
  started: boolean;
  getCombatantsByActor(actor: object): EncounterCombatant[];
}

function combatantsOf(actor: object): EncounterCombatant[] {
  const { modules, combat } = game as unknown as {
    modules: { get(id: string): { active: boolean } | undefined };
    combat?: EncounterCombat | null;
  };
  if (!modules.get(ENCOUNTERS)?.active || !combat?.started) return [];
  return combat.getCombatantsByActor(actor);
}

/** Vrai tant que le combattant n'a pas de décompte : avant son premier tour, on ne sait pas. */
function hasReaction(combatant: EncounterCombatant): boolean {
  const groups = combatant.getFlag(ENCOUNTERS, 'reactionsAvailable');
  if (!Array.isArray(groups) || !groups.length) return true;
  return (groups as { remaining: number }[]).some((group) => group.remaining > 0);
}

export function reactionAvailable(actor: object): boolean {
  const combatants = combatantsOf(actor);
  return !combatants.length || combatants.some(hasReaction);
}

export async function spendReaction(actor: object, name: string): Promise<void> {
  const combatant = combatantsOf(actor).find(hasReaction);
  // La forme d'un `UsedAction` du module, qu'il n'expose pas : il appelle `Serialize` pour l'enregistrer.
  const used = {
    cost: 1,
    name,
    actionGroupUsedFromName: 'base',
    Serialize() {
      return { cost: this.cost, name, actionGroupUsedFromName: this.actionGroupUsedFromName };
    },
  };
  await combatant?.useReaction?.(used);
}
