/**
 * L'effet d'un état à valeur (#121) : la saisie du joueur devient un nom avec la valeur entre crochets, comme la règle
 * l'écrit, et pour *Enhanced* et *Diminished* le bonus d'attribut que posent les effets du Handbook. Le fork d'Advanced
 * Encounters lit les dégâts d'*Afflicted* dans le nom, et seulement avec un type anglais : la clé du système reste.
 */
import { MODULE_ID } from '../../constants';

export const VALUED_STATUSES = ['afflicted', 'enhanced', 'diminished', 'depleted'] as const;
export type ValuedStatus = (typeof VALUED_STATUSES)[number];

export const isValuedStatus = (status: string): status is ValuedStatus =>
  (VALUED_STATUSES as readonly string[]).includes(status);

/** Ce que la fenêtre a recueilli ; les champs dépendent de l'état. */
export type Input = Partial<
  Record<'formula' | 'damageType' | 'amount' | 'attribute' | 'power', string>
>;

/** Les textes et l'icône de la partie, fournis par l'appelant. */
export interface EffectText {
  status(status: ValuedStatus): string;
  attribute(id: string): string;
  icon(status: ValuedStatus): string;
}

export interface ValuedEffect {
  name: string;
  img: string;
  statuses: ValuedStatus[];
  changes: { key: string; mode: number; value: string }[];
  flags: Record<string, { value: Record<string, string | number> }>;
}

/** `CONST.ACTIVE_EFFECT_MODES.ADD`. */
const ADD = 2;
const DAMAGE = /^(?:\d+d\d+(?:[+-]\d+)?|\d+)$/i;

interface Content {
  bracket: string;
  value: Record<string, string | number>;
  changes?: ValuedEffect['changes'];
}

function content(status: ValuedStatus, input: Input, text: EffectText): Content | null {
  if (status === 'afflicted') {
    const formula = (input.formula ?? '').replace(/\s+/g, '');
    const damageType = input.damageType;
    if (!DAMAGE.test(formula) || !damageType) return null;
    return { bracket: `${formula} ${damageType}`, value: { formula, damageType } };
  }
  if (status === 'depleted') {
    const power = (input.power ?? '').replace(/[[\]]/g, '').trim();
    return power ? { bracket: power, value: { power } } : null;
  }
  const amount = Number(input.amount);
  const attribute = input.attribute;
  if (!Number.isInteger(amount) || amount <= 0 || !attribute) return null;
  const signed = status === 'enhanced' ? amount : -amount;
  return {
    bracket: `${signed > 0 ? '+' : '−'}${amount} ${text.attribute(attribute)}`,
    value: { amount, attribute },
    changes: [{ key: `system.attributes.${attribute}.bonus`, mode: ADD, value: String(signed) }],
  };
}

/** `null` : la saisie ne donne pas une valeur utilisable. */
export function buildEffect(
  status: ValuedStatus,
  input: Input,
  text: EffectText,
): ValuedEffect | null {
  const found = content(status, input, text);
  if (!found) return null;
  return {
    name: `${text.status(status)} [${found.bracket}]`,
    img: text.icon(status),
    statuses: [status],
    changes: found.changes ?? [],
    flags: { [MODULE_ID]: { value: found.value } },
  };
}
