/**
 * Icône de la posture sur le jeton. En V13, Foundry dessine sur le jeton `actor.temporaryEffects` (effets qui ont une
 * durée ou un état, `client/canvas/placeables/token.mjs:1685`) ; l'effet d'une posture n'a ni l'un ni l'autre. On
 * l'ajoute à cette liste, à la lecture seulement : aucune donnée ne change. Le suivi des combats la lit aussi.
 *
 * En V14, le jeton lit `appliedEffects` et `showIcon` : l'icône n'y apparaît pas, rien ne casse.
 */
import { wrap } from '../../wrap';
import { logFeatureError } from '../log';
import { stanceEffects, type StanceActor, type StanceEffect } from './stance';

const wrapped = new WeakSet<object>();

export function showStanceIcon(
  documentClass: { prototype: object },
  isActive: () => boolean,
): void {
  const { prototype } = documentClass;
  if (wrapped.has(prototype)) return;
  const found = wrap<StanceActor>(
    prototype,
    'CONFIG.Actor.documentClass.prototype',
    'temporaryEffects',
    function (original) {
      const effects = original() as StanceEffect[];
      try {
        if (!isActive()) return effects;
        const added = stanceEffects(this).filter((effect) => !effects.includes(effect));
        return [...effects, ...added];
      } catch (error) {
        logFeatureError('stances', error);
        return effects;
      }
    },
  );
  if (found) wrapped.add(prototype);
}
