// Les modules du banc : ceux qu'un groupe d'essais active en plus, et le contrôle de ce que l'instance contient.
import type { Page } from '@playwright/test';
import { attendrePret } from './kit/foundry.mjs';
import { ENCOUNTERS, MODULE_ID, SYSTEM } from './world';

export const BENCH = 'cac-banc';
export const TEST_MODULE = 'cac-essai';
export const HANDBOOK = 'cosmere-rpg-stormlight-handbook';
const LIB_WRAPPER = 'lib-wrapper';

/** Actifs dans tout le banc. `E2E_LIBWRAPPER=1` : libWrapper porte les enrobages du module. */
export const ALWAYS = [BENCH, SYSTEM, ...(process.env.E2E_LIBWRAPPER ? [LIB_WRAPPER] : [])];

/** Les modules en plus de chaque projet Playwright (playwright.config.ts), par l'étiquette de ses essais. */
export const GROUPS = {
  '@api': [TEST_MODULE],
  '@encounters': ['socketlib', LIB_WRAPPER, ENCOUNTERS],
  '@handbook': [HANDBOOK],
} as const satisfies Record<string, readonly string[]>;

const active = (page: Page) =>
  page.evaluate(() =>
    game.modules.filter((module: any) => module.active).map((module: any) => module.id as string),
  );

/**
 * Active exactement notre module, ceux du banc et `extra`. Chaque page garde la liste de son chargement : seules celles
 * qui diffèrent sont rechargées. La première est celle du MJ.
 */
export async function setModules(pages: Page[], extra: readonly string[]): Promise<void> {
  await activate(pages, [MODULE_ID, ...ALWAYS, ...extra]);
}

/** Active exactement ces modules. */
export async function activate(pages: Page[], ids: readonly string[]): Promise<void> {
  const wanted = [...new Set(ids)].sort();
  const isWanted = async (page: Page) => (await active(page)).sort().join() === wanted.join();

  const stale: Page[] = [];
  for (const page of pages) if (!(await isWanted(page))) stale.push(page);
  if (!stale.length) return;

  await pages[0]!.evaluate(async (wanted) => {
    const absent = wanted.filter((id) => !game.modules.get(id));
    if (absent.length) throw new Error(`modules absents de l'instance : ${absent.join(', ')}`);
    const configuration = Object.fromEntries(
      game.modules.map((module: any) => [module.id, wanted.includes(module.id)]),
    );
    await game.settings.set('core', 'moduleConfiguration', configuration);
  }, wanted);
  for (const page of stale) {
    await page.reload();
    await attendrePret(page);
    if (!(await isWanted(page))) {
      throw new Error(
        `modules actifs : ${(await active(page)).join()} ; voulus : ${wanted.join()}`,
      );
    }
  }
}

/** Un dossier lié prend la place du module de même identifiant : vérifie que c'est bien lui, par sa version. */
export async function checkVersion(page: Page, id: string, version: string): Promise<void> {
  const found = await page.evaluate((id) => game.modules.get(id)?.version as string, id);
  if (found !== version)
    throw new Error(`${id} : version ${found} dans l'instance, ${version} attendue`);
}
