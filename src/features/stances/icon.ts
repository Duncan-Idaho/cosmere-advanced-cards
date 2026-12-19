/**
 * Icône de la posture sur le jeton. En V13, Foundry dessine sur le jeton `actor.temporaryEffects` (effets qui ont une
 * durée ou un état, `client/canvas/placeables/token.mjs:1685`) ; l'effet d'une posture n'a ni l'un ni l'autre. On
 * l'ajoute à cette liste, à la lecture seulement : aucune donnée ne change. Le suivi des combats la lit aussi.
 *
 * En V14, le jeton lit `appliedEffects` et `showIcon` : l'icône n'y apparaît pas, rien ne casse.
 */
import { logFeatureError } from '../log';
import { stanceEffects, type StanceActor, type StanceEffect } from './stance';

const wrapped = new WeakSet<object>();

/** Le descripteur d'un accesseur, cherché le long de la chaîne des prototypes. */
function findGetter(prototype: object, name: string): (() => StanceEffect[]) | undefined {
  for (let current: object | null = prototype; current; current = Object.getPrototypeOf(current)) {
    const descriptor = Object.getOwnPropertyDescriptor(current, name);
    if (descriptor) return descriptor.get as (() => StanceEffect[]) | undefined;
  }
  return undefined;
}

export function showStanceIcon(
  documentClass: { prototype: object },
  isActive: () => boolean,
): void {
  const { prototype } = documentClass;
  if (wrapped.has(prototype)) return;
  const original = findGetter(prototype, 'temporaryEffects');
  if (!original) return;
  wrapped.add(prototype);

  Object.defineProperty(prototype, 'temporaryEffects', {
    configurable: true,
    get(this: StanceActor) {
      const effects = original.call(this);
      try {
        if (!isActive()) return effects;
        const added = stanceEffects(this).filter((effect) => !effects.includes(effect));
        return [...effects, ...added];
      } catch (error) {
        logFeatureError('stances', error);
        return effects;
      }
    },
  });
}
