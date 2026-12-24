// Fixtures du kit (kit/fixtures.mjs) : une session MJ et une session joueur par worker, avec le canevas, et la remise à
// zéro par l'API après chaque essai (bench-module/). S'y ajoutent les modules du projet Playwright et le contrôle des
// erreurs de console.
import { expect } from '@playwright/test';
import { creerFixtures, type SessionBanc } from './kit/fixtures.mjs';
import { BENCH, HANDBOOK, setModules } from './modules';
import { MODULE_ID, WORLD } from './world';

export interface Options {
  /** Modules actifs en plus, choisis par le projet Playwright. */
  extraModules: readonly string[];
}

interface Fixtures extends Options {
  gm: SessionBanc;
  /** L'utilisateur joueur, propriétaire du personnage. */
  player: SessionBanc;
  /** Morceaux d'erreurs connues, qui ne font pas échouer l'essai. */
  knownErrors: string[];
  checkErrors: void;
}

/** Sessions ouvertes dans ce worker, et nombre d'erreurs déjà contrôlées. */
const checked = new Map<SessionBanc, number>();

async function open(session: SessionBanc, extraModules: readonly string[]): Promise<void> {
  if (!checked.has(session)) checked.set(session, 0);
  // Le MJ, connecté le premier, est en tête ; le joueur suit, même quand l'essai ne se sert pas de lui.
  await setModules(
    [...checked.keys()].map(({ page }) => page),
    extraModules,
  );
  await session.page.waitForFunction(() => canvas.ready === true);
}

/** Souris et clavier au repos : la page sert à l'essai suivant. */
async function release({ page }: SessionBanc): Promise<void> {
  await page.keyboard.up('Alt');
  await page.mouse.move(0, 0);
}

const kit = creerFixtures({
  mj: WORLD.gm,
  joueur: WORLD.player,
  canvas: true,
  moduleEssai: BENCH,
  // Les messages viennent du système et de notre module : ils ne portent pas la marque du kit.
  toutSupprimer: ['combats', 'messages'],
});

export const test = kit.extend<Fixtures>({
  extraModules: [[], { option: true }],
  gm: async ({ mj, extraModules }, use, testInfo) => {
    // Pas de contenu premium dans les instances V14 : ces essais sont notés comme non joués.
    testInfo.skip(
      process.env.E2E_GENERATION === '14' && extraModules.includes(HANDBOOK),
      'Stormlight Handbook absent en V14',
    );
    await open(mj, extraModules);
    await use(mj);
    await release(mj);
  },
  // Le joueur se connecte après le MJ (`gm` demandé pour l'ordre).
  player: async ({ gm, joueur, extraModules }, use) => {
    void gm;
    await open(joueur, extraModules);
    await use(joueur);
    await release(joueur);
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright exige un motif d'objet
  knownErrors: async ({}, use) => {
    await use([]);
  },
  // Après chaque essai, dans chaque session ouverte : aucune erreur de console ne vient de notre module.
  checkErrors: [
    async ({ knownErrors }, use) => {
      await use();
      for (const [session, seen] of checked) {
        const errors = moduleErrors(session.erreurs.slice(seen)).filter(
          (error) => !knownErrors.some((known) => error.includes(known)),
        );
        checked.set(session, session.erreurs.length);
        expect.soft(errors, `erreurs du module (${session.utilisateur})`).toEqual([]);
      }
    },
    { auto: true },
  ],
});

export const moduleErrors = (errors: string[]) =>
  errors.filter((error) => error.includes(MODULE_ID));

export { expect };
