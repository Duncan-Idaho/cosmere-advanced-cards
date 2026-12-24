/**
 * Icône de la posture sur le jeton. En V13, Foundry dessine sur le jeton `actor.temporaryEffects` (effets qui ont une
 * durée ou un état, `client/canvas/placeables/token.mjs:1685`) ; l'effet d'une posture n'a ni l'un ni l'autre. On
 * l'ajoute à cette liste, à la lecture seulement : aucune donnée ne change. Le suivi des combats la lit aussi.
 *
 * En V14, le jeton dessine `actor.appliedEffects` selon `showIcon`, qui par défaut ne montre que les effets temporaires
 * (V14 `client/canvas/placeables/token.mjs:1916`) : l'effet de la posture courante s'y lit comme temporaire.
 */
import { wrap } from '../../wrap';
import { logFeatureError } from '../log';
import { MODALITY, stanceEffects, type StanceActor, type StanceEffect } from './stance';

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

interface IconEffect {
  parent?: {
    system?: { id?: string; modality?: string | null } | null;
    actor?: StanceActor | null;
  } | null;
}

/** V14 seulement : l'icône du jeton y suit `ActiveEffect#isTemporary`. */
export function showStanceEffect(
  documentClass: { prototype: object },
  isActive: () => boolean,
): void {
  const { prototype } = documentClass;
  if (wrapped.has(prototype)) return;
  const found = wrap<IconEffect>(
    prototype,
    'CONFIG.ActiveEffect.documentClass.prototype',
    'isTemporary',
    function (original) {
      const temporary = original() as boolean;
      try {
        if (temporary || this.parent?.system?.modality !== MODALITY || !isActive())
          return temporary;
        const { actor } = this.parent;
        return !!actor && stanceEffects(actor).includes(this as unknown as StanceEffect);
      } catch (error) {
        logFeatureError('stances', error);
        return temporary;
      }
    },
  );
  if (found) wrapped.add(prototype);
}
