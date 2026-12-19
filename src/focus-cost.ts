/**
 * Coûts changés avant la fenêtre de consommation du système, avec leur raison dite dans la fenêtre. Point unique : les
 * règles des fonctions (`addCostRule`) s'y suivent, chacune voyant le coût laissé par la précédente.
 */
import { logFeatureError } from './features/log';

export interface Consumption {
  type: string;
  resource?: string;
  value: { min: number; max: number; actual?: number };
  clone(data: { value: { min: number; max: number } }): Consumption;
}

export interface ConsumingItem {
  actor?: CostActor | null;
  system: { id?: string; activation?: { consumption?: Consumption[] } };
}

export interface CostActor {
  name: string | null;
}

export interface CostChange {
  consumption: Consumption[];
  reason: string;
  /**
   * Montant proposé pour une entrée dont le joueur peut changer le montant : le système préremplit la fenêtre avec le
   * minimum, il faut le remplacer à son affichage.
   */
  preset?: { index: number; amount: number };
}

export type CostRule = (
  item: ConsumingItem,
  actor: CostActor,
  consumption: Consumption[],
  /** Les changements des règles précédentes. */
  applied: readonly CostChange[],
) => CostChange | null;

/** La fenêtre de consommation du système : ses coûts copiés et l'objet d'origine. */
export interface ConsumeDialog {
  item: ConsumingItem;
  consumeData: Consumption[];
}

const rules = new Map<string, CostRule>();
/** Les règles qui passent après toutes les autres. */
const lastRules = new Map<string, CostRule>();
const changes = new WeakMap<ConsumingItem, CostChange[]>();
const presented = new WeakSet<ConsumeDialog>();

export function addCostRule(name: string, rule: CostRule, { last = false } = {}): void {
  (last ? lastRules : rules).set(name, rule);
}

/**
 * Au `preUseItem`, juste avant que le système n'ouvre sa fenêtre de consommation (`item.ts:1303` du système 3.1.2).
 * La fenêtre copie les coûts dès sa construction (`item-consume.ts`), dans la suite synchrone de ce hook : la liste
 * changée ne reste sur l'objet que jusqu'à la microtâche suivante. Rien n'est enregistré, et aucune fiche ne peut la
 * lire entre-temps.
 */
function applyRules(item: ConsumingItem, options: { actor?: CostActor }): void {
  changes.delete(item);
  const { activation } = item.system;
  const actor = options.actor ?? item.actor;
  if (!activation || !actor) return;

  const original = activation.consumption;
  let consumption = original ?? [];
  const applied: CostChange[] = [];
  for (const [name, rule] of [...rules, ...lastRules]) {
    try {
      const change = rule(item, actor, consumption, applied);
      if (!change) continue;
      consumption = change.consumption;
      applied.push(change);
    } catch (error) {
      logFeatureError(name, error);
    }
  }
  if (!applied.length) return;

  changes.set(item, applied);
  activation.consumption = consumption;
  queueMicrotask(() => {
    activation.consumption = original!;
  });
}

/** À chaque affichage de la fenêtre : les raisons, et les montants proposés au premier. */
function showChanges(dialog: ConsumeDialog, element: HTMLElement): void {
  const applied = changes.get(dialog.item);
  const form = element.querySelector('form');
  if (!applied || !form) return;

  if (!presented.has(dialog)) {
    presented.add(dialog);
    for (const { preset } of applied) {
      if (!preset) continue;
      dialog.consumeData[preset.index]!.value.actual = preset.amount;
      const input = form.querySelector<HTMLInputElement>(`input[name="[${preset.index}].value"]`);
      if (input) input.value = String(preset.amount);
    }
  }

  if (form.querySelector('.cac-cost-note')) return;
  const notes = applied.map(({ reason }) => {
    const note = element.ownerDocument.createElement('p');
    note.className = 'cac-cost-note';
    note.textContent = reason;
    return note;
  });
  form.prepend(...notes);
}

/** Au hook `init`, après les réglages des fonctions. */
export function registerFocusCost(): void {
  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };
  const on = <Args extends unknown[]>(name: string, run: (...args: Args) => void): void => {
    hooks.on(name, (...args: never[]) => {
      try {
        run(...(args as unknown as Args));
      } catch (error) {
        logFeatureError('focusCost', error);
      }
    });
  };
  on('cosmere-rpg.preUseItem', applyRules);
  on('renderItemConsumeDialog', showChanges);
}
