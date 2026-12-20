/**
 * *Enhanced* (#98) : le bonus d'un attribut (`system.attributes.<attr>.bonus`, posé par les effets *Enhanced*) compte
 * aussi dans les formules des talents et actions qui lisent `@attr.<attr>`. Le système ne donne que la valeur
 * (`getRollData`, `documents/actor.ts:1347-1356` du système 3.1.2) ; ses défenses, sa santé, son focus et son
 * investiture maximums ne passent pas par là et restent sur la valeur, comme la règle.
 */
import { wrap } from '../../wrap';
import { logFeatureError } from '../log';
import { isActive } from './index';

interface AttributeActor {
  system?: { attributes?: Record<string, { value?: number; bonus?: number } | undefined> };
}
interface RollData {
  attr?: Record<string, number>;
}

/** Ajoute le bonus de chaque attribut à `data.attr`, sans rien changer d'autre. */
export function addAttributeBonus<T extends RollData>(actor: AttributeActor, data: T): T {
  const { attr } = data;
  if (!attr) return data;
  const attributes = actor.system?.attributes ?? {};
  const bonuses = Object.keys(attr).map((id) => [id, attributes[id]?.bonus] as const);
  if (!bonuses.some(([, bonus]) => bonus)) return data;
  const added = { ...attr };
  for (const [id, bonus] of bonuses) {
    if (typeof bonus === 'number' && bonus !== 0) added[id] = (added[id] ?? 0) + bonus;
  }
  return { ...data, attr: added };
}

/**
 * Les changements des effets lisent `@attr` par `getRollData` (`documents/active-effect.ts:126`) : le maximum
 * d'investiture d'un Radiant (`2 + max(@attr.awa, @attr.pre)`) en est un. Il reste sur la valeur, et ne dépend pas de
 * l'ordre dans lequel les effets s'appliquent : pendant leur application, le bonus n'est pas ajouté.
 */
let applyingEffect = 0;

/** Enrobe `getRollData` de la classe des acteurs ; l'état du réglage est relu à chaque appel. */
export function wrapRollData(
  documentClass: { prototype: object },
  effectClass?: { prototype: object },
): void {
  try {
    if (effectClass) {
      wrap(
        effectClass.prototype,
        'CONFIG.ActiveEffect.documentClass.prototype',
        'apply',
        (wrapped, ...args) => {
          applyingEffect++;
          try {
            return wrapped(...args);
          } finally {
            applyingEffect--;
          }
        },
      );
    }
    wrap<AttributeActor>(
      documentClass.prototype,
      'CONFIG.Actor.documentClass.prototype',
      'getRollData',
      function (wrapped) {
        const data = wrapped() as RollData;
        return isActive() && !applyingEffect ? addAttributeBonus(this, data) : data;
      },
    );
  } catch (error) {
    logFeatureError('conditions', error);
  }
}
