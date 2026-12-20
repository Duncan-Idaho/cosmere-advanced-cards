/**
 * Enrobe une méthode ou un accesseur d'une classe de Foundry ou du système. Avec libWrapper, l'enrobage lui est
 * confié : il ordonne ceux des modules et signale leurs conflits. Sans lui, la propriété est redéfinie sur la classe.
 */
import { MODULE_ID } from './constants';
import { logFeatureError } from './features/log';

export type Wrapper<This> = (
  this: This,
  wrapped: (...args: unknown[]) => unknown,
  ...args: unknown[]
) => unknown;

interface LibWrapper {
  register(moduleId: string, target: string, wrapper: Wrapper<never>, type: string): unknown;
}

function installedLibWrapper(): LibWrapper | undefined {
  const { libWrapper } = globalThis as unknown as { libWrapper?: LibWrapper };
  if (!libWrapper) return undefined;
  const { modules } = game as unknown as {
    modules?: { get(id: string): { active?: boolean } | undefined };
  };
  return modules?.get('lib-wrapper')?.active ? libWrapper : undefined;
}

function findDescriptor(prototype: object, name: string): PropertyDescriptor | undefined {
  for (let current: object | null = prototype; current; current = Object.getPrototypeOf(current)) {
    const descriptor = Object.getOwnPropertyDescriptor(current, name);
    if (descriptor) return descriptor;
  }
  return undefined;
}

/**
 * `path` : le chemin global du prototype, comme libWrapper le désigne. `mixed` : l'enrobage n'appelle pas toujours
 * l'original. Rend faux si la propriété n'existe pas ou n'est ni une méthode ni un accesseur.
 */
export function wrap<This>(
  prototype: object,
  path: string,
  name: string,
  wrapper: Wrapper<This>,
  { mixed = false } = {},
): boolean {
  const descriptor = findDescriptor(prototype, name);
  const getter = descriptor?.get;
  const method: unknown = descriptor?.value;
  if (!getter && typeof method !== 'function') return false;

  const libWrapper = installedLibWrapper();
  if (libWrapper) {
    try {
      const type = mixed ? 'MIXED' : 'WRAPPER';
      libWrapper.register(MODULE_ID, `${path}.${name}`, wrapper as Wrapper<never>, type);
      return true;
    } catch (error) {
      // Refusé par libWrapper : la fonction du module ne doit pas disparaître pour autant.
      logFeatureError('libWrapper', error);
    }
  }

  Object.defineProperty(
    prototype,
    name,
    getter
      ? {
          configurable: true,
          get(this: This) {
            return wrapper.call(this, () => getter.call(this));
          },
        }
      : {
          configurable: true,
          writable: true,
          value: function (this: This, ...args: unknown[]) {
            const original = method as (...args: unknown[]) => unknown;
            return wrapper.call(this, (...passed) => original.apply(this, passed), ...args);
          },
        },
  );
  return true;
}
