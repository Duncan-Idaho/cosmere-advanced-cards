// Banc par le service de bancs du poste : réserve une place, lie nos dossiers dans l'instance, active les modules et
// prépare le monde ; la fonction rendue libère la place, même en échec. Sans service : « banc en jeu non disponible ».
import { encountersModule } from './encounters';
import { miseEnPlace } from './kit/mise-en-place.mjs';
import { ALWAYS, checkVersion, ENCOUNTERS, setModules } from './modules';
import { seedWorld } from './seed';
import { MODULE_ID, WORLD } from './world';

export default async function globalSetup(): Promise<() => Promise<void>> {
  // Avant la réservation : la place n'attend pas le réseau. Sans jeton, rien à télécharger : le kit dira
  // « banc en jeu non disponible ».
  const encounters = process.env.FOUNDRY_BANCS_JETON ? await encountersModule() : undefined;
  return miseEnPlace({
    module: MODULE_ID,
    // `E2E_GENERATION=14` : la même suite sur Foundry 14, avec le système Cosmere porté que sert le service.
    generation: process.env.E2E_GENERATION ?? '13',
    // dist/ : le module construit (`npm run build`, fait par `npm run test:e2e`).
    liens: [
      'dist',
      'tests/e2e/bench-module',
      'tests/e2e/test-module',
      ...(encounters ? [encounters.folder] : []),
    ],
    modules: ALWAYS,
    mj: WORLD.gm,
    joueurs: [WORLD.player],
    preparer: async (page) => {
      if (encounters) await checkVersion(page, ENCOUNTERS, encounters.version);
      await setModules([page], []);
      // Le monde d'une instance V14 s'ouvre en pause, et le joueur ne bouge alors pas son jeton.
      await page.evaluate(() => {
        if (game.paused) game.togglePause(false, { broadcast: true });
      });
      await seedWorld(page);
    },
  })();
}
