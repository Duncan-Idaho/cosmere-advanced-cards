/**
 * Cosmere Enhanced System (« le socle ») : le module exigé qui porte les règles des états. Son API n'est lue qu'ici, au
 * moment de s'en servir : l'ordre des `init` de deux modules n'est pas garanti.
 */
import type {
  CosmereEnhancedSystemApi,
  InfusionChange,
  RuleEvent,
  RuleRequest,
  StateChange,
  TurnEvent,
} from 'cosmere-enhanced-system/src/api/types';

export type {
  CosmereEnhancedSystemApi,
  CostModifier,
  EffectTemplate,
  Infusion,
  InfusionChange,
  InfusionInto,
  InfusionRule,
  InfusionTarget,
  ResolvedRoll,
  RuleEvent,
  RuleRequest,
  StateChange,
  StateValues,
  TurnEvent,
  UndoToken,
} from 'cosmere-enhanced-system/src/api/types';

export const CES_ID = 'cosmere-enhanced-system';

export function ces(): CosmereEnhancedSystemApi {
  const { modules } = game as unknown as {
    modules?: { get(id: string): { api?: CosmereEnhancedSystemApi } | undefined };
  };
  const api = modules?.get(CES_ID)?.api;
  if (!api) throw new Error(`${CES_ID} : API absente, le module est exigé`);
  return api;
}

interface Announced {
  /** Chez un seul client : celui qui joue la règle, donc souvent un joueur. */
  rule: RuleEvent;
  /** Chez le MJ actif. */
  turn: TurnEvent;
  /** Chez tous les clients. */
  stateChange: StateChange;
  /** Chez tous les clients. */
  infusionChange: InfusionChange;
}

/** Écoute une annonce du socle. */
export function onCes<Name extends keyof Announced>(
  name: Name,
  callback: (event: Announced[Name]) => void,
): void {
  const hooks = Hooks as unknown as { on(name: string, callback: (event: never) => void): void };
  hooks.on(`${CES_ID}.${name}`, callback);
}

/**
 * À la fin de l'`init` du socle, pour ce qui s'inscrit chez lui. À appeler au chargement du script : à notre `init`, le
 * sien a pu passer.
 */
export function onceCesReady(callback: (api: CosmereEnhancedSystemApi) => void): void {
  const hooks = Hooks as unknown as {
    once(name: string, callback: (api: CosmereEnhancedSystemApi) => void): void;
  };
  hooks.once(`${CES_ID}.init`, callback);
}

/**
 * La valeur d'un état, si elle est entière. Le socle rend une valeur vide pour un effet sans montant : elle reste à
 * demander.
 */
export const knownValue = <T extends object>(value: T | null | undefined): T | null =>
  value && Object.values(value).every(Boolean) ? value : null;

/**
 * La dépense remise par « Décider plus tard » : sa carte, du socle, dit déjà le résultat, et l'annonce `done` ne la
 * distingue pas. Dette assumée (#167) : on lit son drapeau interne `later` (`src/foundry/infusions/later.ts`, v1.14.0),
 * à remplacer par un champ public demandé au socle. Absent ou d'une autre forme : faux, un doublon vaut mieux qu'un
 * résultat perdu.
 */
export function saidBySocle({ actor, combat, data }: RuleRequest): boolean {
  const { messages } = game as unknown as {
    messages: {
      contents: { author?: { isGM?: boolean } | null; getFlag(s: string, k: string): unknown }[];
    };
  };
  return messages.contents.some((message) => {
    if (!message.author?.isGM) return false;
    const later = message.getFlag(CES_ID, 'later') as
      { request?: Partial<RuleRequest> } | undefined;
    const waited = later?.request;
    return waited?.actor === actor && waited.combat === combat && waited.data?.round === data.round;
  });
}
