import { MODULE_ID } from '../constants';
import * as expandTargets from './expand-targets';
import * as recoverySplit from './recovery-split';

/** Une fonction des cartes : un dossier `src/features/<fonction>/` qui exporte ces trois fonctions. */
export interface CardFeature {
  /** Déclare ses réglages, au hook `init`. */
  register(): void;
  /** Dit si la fonction est activée ; relu à chaque carte. */
  isActive(): boolean;
  /** Enrichit une carte rendue, sections du système comprises. */
  onRenderCard(message: ChatMessage, html: HTMLElement): void | Promise<void>;
}

/** Les fonctions par nom, dans l'ordre d'application : `{ <fonction>: import * as … }`. */
export type FeatureRegistry = Readonly<Record<string, CardFeature>>;

export const features: FeatureRegistry = { expandTargets, recoverySplit };

export function logFeatureError(name: string, error: unknown): void {
  console.error(`${MODULE_ID} | ${name}`, error);
}

/** Enregistre chaque fonction ; l'échec de l'une n'empêche pas les autres. */
export function registerFeatures(registry: FeatureRegistry): void {
  for (const [name, feature] of Object.entries(registry)) {
    try {
      feature.register();
    } catch (error) {
      logFeatureError(name, error);
    }
  }
}
