// Types du kit de banc (version : fichier VERSION) pour un module en TypeScript : fixtures.mjs sans retypage.
//   import { creerFixtures } from './kit/fixtures.mjs';
//   export const test = creerFixtures({ moduleEssai: 'mon-module-essais' });   // typé par ce fichier
import type { TestType } from '@playwright/test';
import type { SessionBanc } from './foundry.mjs';

export type { SessionBanc };

export interface FixturesEssai {
  /** Marque propre à l'essai, à poser sur chaque document créé (voir `marquer`). */
  marque: string;
  reglages: { poser(cle: string, valeur: unknown): Promise<void> };
  remiseAZero: void;
}

export interface FixturesWorker {
  mj: SessionBanc;
  joueur: SessionBanc;
}

export interface OptionsFixtures {
  mj?: string;
  joueur?: string;
  canvas?: boolean;
  moduleEssai?: string | null;
  toutSupprimer?: string[];
}

export function creerFixtures(options?: OptionsFixtures): TestType<FixturesEssai, FixturesWorker>;
