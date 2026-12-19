/**
 * Main secondaire (#43) : une Strike avec l'arme tenue en main secondaire coûte 2 focus, 1 avec le trait Offhand actif.
 * Seule l'action Strike d'une arme est visée : *Reactive Strike*, les talents et *Unarmed Attack* (sans main) ne
 * passent pas par elle.
 */
import { MODULE_ID } from '../../constants';
import { addCostRule, type Consumption, type CostRule } from '../../focus-cost';

const SETTING = 'offhandStrike';
const COST = 2;
const REDUCED_COST = 1;

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.offhandStrike': boolean;
  }
}

/** L'arme qui porte sa Strike (`item.ts:1981` du système 3.1.2). */
interface Weapon {
  actor?: unknown;
  system: { equipped?: boolean; equip?: { hand?: string | null; hold?: string | null } };
  isTraitActive(trait: string): boolean;
}

interface StrikeAction {
  isStrikeAction?: boolean;
  parent?: Weapon | null;
  system: {
    schema: { getField(path: string): { element: unknown } };
  };
}

type ConsumptionModel = new (data: object, context: object) => Consumption;

/** Une entrée de coût comme le système en lit : focus de l'acteur qui porte l'arme (action → arme → acteur). */
function focusEntry(item: StrikeAction): Consumption {
  const field = item.system.schema.getField('activation.consumption').element as {
    constructor: { getModelForType(type: string): ConsumptionModel };
  };
  const Model = field.constructor.getModelForType('resource');
  return new Model(
    {
      type: 'resource',
      resource: 'foc',
      // Un intervalle, et non un montant fixe : le joueur peut le changer dans la fenêtre.
      value: { min: 0, max: COST },
      matchDocument: { steps: [{ target: 'parent' }, { target: 'parent' }] },
    },
    { parent: item.system },
  );
}

const offhandCost: CostRule = (item, actor, consumption) => {
  if (!isActive()) return null;
  const strike = item as unknown as StrikeAction;
  const weapon = strike.parent;
  if (!strike.isStrikeAction || !weapon?.actor) return null;

  const { equipped, equip } = weapon.system;
  if (!equipped || equip?.hand !== 'off_hand' || equip.hold === 'two_handed') return null;

  const reduced = weapon.isTraitActive('offhand');
  const amount = reduced ? REDUCED_COST : COST;
  const reason = reduced ? 'reasonTrait' : 'reason';
  return {
    consumption: [...consumption, focusEntry(strike)],
    reason: game.i18n!.format(`${MODULE_ID}.offhandStrike.${reason}`, {
      name: actor.name ?? '',
      amount: String(amount),
    }),
    preset: { index: consumption.length, amount },
  };
};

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
  addCostRule(SETTING, offhandCost);
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Rien à ajouter aux cartes : la fonction agit à l'usage de l'action. */
export function onRenderCard(): void {}
