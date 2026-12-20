/**
 * Ce que les autres modules peuvent faire, par `game.modules.get('cosmere-advanced-cards').api`, à partir du hook
 * `init` de ce module. Les noms sont publics : les changer casse ces modules. Décrit dans le README.
 */
import { MODULE_ID } from './constants';
import { currentStance, type Stance, type StanceActor } from './features/stances/stance';
import { addCostRule, type CostRule } from './focus-cost';
import { addRollProvider, type RollProvider } from './roll-sources';

/** Les sources et les règles d'un autre module, à part de celles des fonctions. */
export const API_PREFIX = 'api:';

export interface CardsApi {
  /** Apporte des sources à chaque jet ; le même `id` remplace. */
  addRollSource(id: string, provider: RollProvider): void;
  /** Change un coût avant la fenêtre de consommation ; le même `id` remplace. `last` : après les autres. */
  addCostRule(id: string, rule: CostRule, options?: { last?: boolean }): void;
  /** La posture active d'un acteur, ou `null`. */
  currentStance(actor: Pick<StanceActor, 'getMode'>): Stance | null;
}

function check(id: unknown, callback: unknown): void {
  if (typeof id !== 'string' || !id) throw new TypeError(`${MODULE_ID} : identifiant attendu`);
  if (typeof callback !== 'function') throw new TypeError(`${MODULE_ID} : fonction attendue`);
}

export const api: CardsApi = Object.freeze({
  addRollSource(id, provider) {
    check(id, provider);
    addRollProvider(`${API_PREFIX}${id}`, provider);
  },
  addCostRule(id, rule, options) {
    check(id, rule);
    addCostRule(
      `${API_PREFIX}${id}`,
      (item, actor, consumption, applied) => {
        // Des copies des listes : en ajouter ou retirer une entrée ne doit toucher ni l'objet ni la suite.
        const change = rule(item, actor, [...consumption], [...applied]);
        if (!change) return null;
        const { preset } = change;
        if (
          !Array.isArray(change.consumption) ||
          typeof change.reason !== 'string' ||
          (preset && !change.consumption[preset.index])
        ) {
          throw new TypeError('changement de coût invalide');
        }
        return change;
      },
      options,
    );
  },
  currentStance,
} satisfies CardsApi);

/** Au hook `init`. */
export function registerApi(): void {
  const { modules } = game as unknown as {
    modules?: { get(id: string): { api?: CardsApi } | undefined };
  };
  const module = modules?.get(MODULE_ID);
  if (module) module.api = api;
}
