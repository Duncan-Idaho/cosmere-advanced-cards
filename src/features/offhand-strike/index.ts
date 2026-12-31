/**
 * Main secondaire (#43) : une Strike avec l'arme tenue en main secondaire coûte 2 focus, 1 avec le trait Offhand actif.
 * Les mains nues (#172) occupent une main elles aussi : principale si elle n'a pas frappé ce tour, sinon secondaire, au
 * même coût (1 avec l'expertise). *Reactive Strike* et les talents qui attaquent à mains nues sont d'autres actions :
 * ils ne comptent pas.
 */
import { MODULE_ID } from '../../constants';
import { addCostRule, type Consumption, type CostRule } from '../../focus-cost';
import { logFeatureError } from '../log';
import { handsUsed, rememberStrike, watchTurns, type Hand } from './hands';

const SETTING = 'offhandStrike';
const COST = 2;
const REDUCED_COST = 1;

/** L'action *Unarmed Attack* du système et du Mistborn Handbook, puis celle du Stormlight Handbook. */
const UNARMED = new Set(['unarmed-attack', 'unarmed']);

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.offhandStrike': boolean;
  }
}

/** L'arme qui porte sa Strike (`item.ts:1952` du système 3.2.1). */
interface Weapon {
  actor?: unknown;
  system: { equipped?: boolean; equip?: { hand?: string | null; hold?: string | null } };
  isTraitActive(trait: string): boolean;
}

interface Attacker {
  uuid: string;
  name: string | null;
  type: string;
  system: { expertises?: Iterable<{ type: string; id: string }> };
}

interface StrikeAction {
  isStrikeAction?: boolean;
  actor?: Attacker | null;
  parent?: (Weapon & { documentName?: string }) | null;
  system: {
    id?: string;
    schema: { getField(path: string): { element: unknown } };
  };
}

/** Ce qu'une attaque fait des mains du personnage. */
interface Attack {
  unarmed: boolean;
  hands: Hand[];
  /** Une main déjà prise : on le rappelle, sans rien bloquer. */
  reminder?: 'handsUsed' | 'handUsed';
}

type ConsumptionModel = new (data: object, context: object) => Consumption;

/** Une entrée de coût comme le système en lit : focus de l'acteur qui porte l'arme ou l'action. */
function focusEntry(item: StrikeAction): Consumption {
  const field = item.system.schema.getField('activation.consumption').element as {
    constructor: { getModelForType(type: string): ConsumptionModel };
  };
  const Model = field.constructor.getModelForType('resource');
  // L'action d'une arme remonte deux fois jusqu'à l'acteur, *Unarmed Attack* une seule.
  const steps = [{ target: 'parent' }];
  if (item.parent?.documentName !== 'Actor') steps.push({ target: 'parent' });
  return new Model(
    {
      type: 'resource',
      resource: 'foc',
      // Un intervalle, et non un montant fixe : le joueur peut le changer dans la fenêtre.
      value: { min: 0, max: COST },
      matchDocument: { steps },
    },
    { parent: item.system },
  );
}

/** L'attaque que ferait cette action maintenant, ou `null` : ni Strike d'une arme portée, ni mains nues. */
function attackOf(item: StrikeAction, actor: Attacker): Attack | null {
  // Les adversaires font plusieurs Strikes de leur profil dans un tour (FAQ) : leurs mains ne se comptent pas.
  const character = actor.type === 'character';
  if (character && item.actor && UNARMED.has(item.system.id ?? '')) {
    const used = handsUsed(actor.uuid);
    if (!used) return { unarmed: true, hands: [] };
    const free = (['main', 'off'] as const).find((hand) => !used.has(hand));
    return free
      ? { unarmed: true, hands: [free] }
      : { unarmed: true, hands: [], reminder: 'handsUsed' };
  }

  const weapon = item.parent;
  if (!item.isStrikeAction || !weapon?.actor) return null;
  const { equipped, equip } = weapon.system;
  if (!equipped) return null;
  const hands: Hand[] =
    equip?.hold === 'two_handed' ? ['main', 'off'] : [equip?.hand === 'off_hand' ? 'off' : 'main'];
  const used = character ? handsUsed(actor.uuid) : null;
  const punched = hands.some((hand) => used?.get(hand));
  return { unarmed: false, hands, reminder: punched ? 'handUsed' : undefined };
}

/** Le coût de la main secondaire, et le trait ou l'expertise qui le réduit. */
function reduction(
  item: StrikeAction,
  actor: Attacker,
  { unarmed, hands }: Attack,
): { amount: number; reason: string } | null {
  if (hands.length !== 1 || hands[0] !== 'off') return null;
  const reduced = unarmed
    ? [...(actor.system.expertises ?? [])].some(
        ({ type, id }) => type === 'weapon' && UNARMED.has(id),
      )
    : item.parent!.isTraitActive('offhand');
  const [plain, less] = unarmed
    ? ['unarmedReason', 'unarmedReasonExpertise']
    : ['reason', 'reasonTrait'];
  return { amount: reduced ? REDUCED_COST : COST, reason: reduced ? less! : plain! };
}

const offhandCost: CostRule = (consuming, costActor, consumption) => {
  if (!isActive()) return null;
  const item = consuming as unknown as StrikeAction;
  const actor = costActor as unknown as Attacker;
  const attack = attackOf(item, actor);
  if (!attack) return null;

  const format = (key: string, amount?: number) =>
    game.i18n!.format(`${MODULE_ID}.offhandStrike.${key}`, {
      name: actor.name ?? '',
      amount: String(amount ?? ''),
    });
  if (attack.reminder) ui.notifications!.warn(format(attack.reminder));

  const cost = reduction(item, actor, attack);
  if (!cost) return null;
  return {
    consumption: [...consumption, focusEntry(item)],
    reason: format(cost.reason, cost.amount),
    preset: { index: consumption.length, amount: cost.amount },
  };
};

/**
 * `cosmere-rpg.useItem` : l'attaque est faite (fenêtres validées, coûts payés), ses mains ont frappé. Chez le seul
 * client qui attaque.
 */
function onUse(item: StrikeAction, options: { actor?: Attacker }): void {
  const actor = options.actor ?? item.actor;
  if (!actor || !isActive()) return;
  const attack = attackOf(item, actor);
  if (attack) rememberStrike(actor.uuid, attack.hands, attack.unarmed ? 'unarmed' : 'weapon');
}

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
  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };
  hooks.on('cosmere-rpg.useItem', (item: StrikeAction, options: { actor?: Attacker }) => {
    try {
      onUse(item, options);
    } catch (error) {
      logFeatureError(SETTING, error);
    }
  });
  watchTurns();
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** Rien à ajouter aux cartes : la fonction agit à l'usage de l'action. */
export function onRenderCard(): void {}
