// Banc par le service de bancs du poste : réserve une place, lie nos dossiers dans l'instance, active les modules et
// prépare le monde ; la fonction rendue libère la place, même en échec. Sans service : « banc en jeu non disponible ».
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { miseEnPlace } from './kit/mise-en-place.mjs';
import { ALWAYS, checkVersion, setModules } from './modules';
import { seedWorld } from './seed';
import { ENCOUNTERS, MODULE_ID, SYSTEM, WORLD } from './world';

// L'instance sert le socle et le fork d'Advanced Encounters à leur dernière release. Pour essayer autre chose (module
// construit, original en amont), une variable donne son dossier, qui remplace alors le module servi.
const REPLACEMENTS = [
  [SYSTEM, 'E2E_SYSTEM_MODULE'],
  [ENCOUNTERS, 'E2E_ENCOUNTERS_MODULE'],
] as const;

/**
 * Les dossiers donnés, copiés pour ce lancement : Foundry verrouille et modifie les compendiums, que deux bancs se
 * disputeraient.
 */
function replacements(run: string) {
  return REPLACEMENTS.flatMap(([id, variable]) => {
    const given = process.env[variable];
    if (!given) return [];
    if (!existsSync(path.join(given, 'module.json'))) {
      throw new Error(`${variable} : pas de module.json dans « ${given} »`);
    }
    const folder = path.join(run, id);
    cpSync(given, folder, { recursive: true });
    const { version } = JSON.parse(readFileSync(path.join(folder, 'module.json'), 'utf8')) as {
      version: string;
    };
    return [{ id, folder, version }];
  });
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const run = mkdtempSync(path.join(tmpdir(), 'cac-banc-'));
  const removeCopies = () => rmSync(run, { recursive: true, force: true });
  try {
    const linked = replacements(run);
    const release = await miseEnPlace({
      module: MODULE_ID,
      // `E2E_GENERATION=14` : la même suite sur Foundry 14, avec le système Cosmere porté que sert le service.
      generation: process.env.E2E_GENERATION ?? '13',
      // dist/ : le module construit (`npm run build`, fait par `npm run test:e2e`).
      liens: [
        'dist',
        'tests/e2e/bench-module',
        'tests/e2e/test-module',
        ...linked.map(({ folder }) => folder),
      ],
      modules: ALWAYS,
      mj: WORLD.gm,
      joueurs: [WORLD.player],
      preparer: async (page) => {
        for (const { id, version } of linked) await checkVersion(page, id, version);
        await setModules([page], []);
        // Le monde d'une instance V14 s'ouvre en pause, et le joueur ne bouge alors pas son jeton.
        await page.evaluate(() => {
          if (game.paused) game.togglePause(false, { broadcast: true });
        });
        await seedWorld(page);
      },
    })();
    return async () => {
      await release();
      removeCopies();
    };
  } catch (error) {
    removeCopies();
    throw error;
  }
}
