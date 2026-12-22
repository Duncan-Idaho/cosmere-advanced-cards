// Kit de banc (version : fichier VERSION) : gestes communs dans Foundry, par l'API de la page (page.evaluate).
// Connexion d'un utilisateur, activation des modules, utilisateurs du monde, marque des documents d'un essai et
// remise à zéro entre deux essais.
/* global game, CONST, ui, foundry -- exécutés dans la page de Foundry */

/** Foundry refuse les écrans trop petits. */
export const VUE = { width: 1600, height: 900 };

/** Portée et clé du drapeau qui marque les documents créés par un essai (flags.world.banc). */
export const PORTEE_MARQUE = 'world';
export const CLE_MARQUE = 'banc';

/** Données de création marquées : Actor.create(marquer({ name, type }, marque)). */
export function marquer(donnees, marque) {
  const flags = donnees.flags ?? {};
  return { ...donnees, flags: { ...flags, [PORTEE_MARQUE]: { ...(flags[PORTEE_MARQUE] ?? {}), [CLE_MARQUE]: marque } } };
}

export async function attendrePret(page, delaiMs = 90_000) {
  await page.waitForFunction(() => typeof game !== 'undefined' && game.ready === true, null, { timeout: delaiMs });
}

/**
 * Ouvre un contexte de navigateur séparé (donc une session Foundry séparée) et rejoint le monde.
 * @returns {Promise<{ context, page, utilisateur: string, erreurs: string[] }>}
 */
export async function connecter(navigateur, url, utilisateur, { canvas = false } = {}) {
  const context = await navigateur.newContext({ baseURL: url, viewport: VUE });
  // Réglage client posé avant le chargement : évite un rechargement.
  await context.addInitScript((sansCanvas) => localStorage.setItem('core.noCanvas', sansCanvas), String(!canvas));
  const page = await context.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(`${m.text()} (${m.location().url})`); });
  await page.goto('/join');
  // `userid` en V13, `userId` en V14.
  await page.selectOption('select[name="userid" i]', { label: utilisateur });
  await page.click('button[name="join"]');
  await attendrePret(page);
  return { context, page, utilisateur, erreurs };
}

/** Quitte : fermer le contexte libère l'utilisateur pour une autre connexion. */
export async function quitter(session) {
  await session?.context.close();
}

/** Active les modules (MJ), recharge la page une fois et vérifie qu'ils sont actifs. */
export async function activerModules(page, ids) {
  const aRecharger = await page.evaluate(async (modules) => {
    const absents = modules.filter((id) => !game.modules.get(id));
    if (absents.length) throw new Error(`modules absents de l'instance : ${absents.join(', ')}`);
    if (modules.every((id) => game.modules.get(id).active)) return false;
    const configuration = { ...game.settings.get('core', 'moduleConfiguration') };
    for (const id of modules) configuration[id] = true;
    await game.settings.set('core', 'moduleConfiguration', configuration);
    return true;
  }, ids);
  if (!aRecharger) return;
  await page.reload();
  await attendrePret(page);
  const inactifs = await page.evaluate((modules) => modules.filter((id) => !game.modules.get(id)?.active), ids);
  if (inactifs.length) throw new Error(`modules toujours inactifs : ${inactifs.join(', ')} (dépendances ? compatibilité ?)`);
}

/** Crée l'utilisateur s'il n'existe pas (MJ) ; rôle : PLAYER, TRUSTED, ASSISTANT ou GAMEMASTER. */
export async function assurerUtilisateur(page, nom, role = 'PLAYER') {
  await page.evaluate(async ({ nom, role }) => {
    if (game.users.getName(nom)) return;
    await foundry.documents.User.create({ name: nom, role: CONST.USER_ROLES[role] });
  }, { nom, role });
}

/** Lit un réglage (« module.cle »). */
export async function lireReglage(page, cle) {
  return page.evaluate((cle) => {
    const i = cle.indexOf('.');
    return game.settings.get(cle.slice(0, i), cle.slice(i + 1));
  }, cle);
}

/** Pose un réglage (« module.cle ») ; rend la valeur d'avant. */
export async function poserReglage(page, cle, valeur) {
  return page.evaluate(async ({ cle, valeur }) => {
    const i = cle.indexOf('.');
    const [ns, k] = [cle.slice(0, i), cle.slice(i + 1)];
    const avant = game.settings.get(ns, k);
    await game.settings.set(ns, k, valeur);
    return avant;
  }, { cle, valeur });
}

/**
 * Attend le repos de la page (le module d'essai a chargé repos.mjs) : ni gestionnaire de hook ni demande au serveur en
 * attente pendant deux allers-retours de suite. Rend false si le repos n'est pas venu dans la limite (ms) : par exemple
 * un gestionnaire qui attend la réponse à un dialogue. À appeler après avoir vu l'effet du geste, quand il en a un.
 */
export async function attendreRepos(page, { limite = 10_000 } = {}) {
  return page.evaluate(async (limite) => {
    const repos = globalThis[Symbol.for('banc.repos')];
    if (!repos) throw new Error('attente de repos absente : le module d\'essai doit charger repos.mjs (suivreHooks)');
    return repos.attendre(limite);
  }, limite);
}

/** Oublie ce qui reste en attente dans la page ; sans effet si repos.mjs n'est pas chargé. */
export async function oublierAttentes(page) {
  await page.evaluate(() => globalThis[Symbol.for('banc.repos')]?.oublier());
}

/** Ferme les fenêtres ouvertes (fiches, dialogues) d'une session, sans toucher à l'interface fixe. */
export async function fermerFenetres(page) {
  await page.evaluate(async () => {
    const fermer = [];
    for (const app of Object.values(ui.windows ?? {})) fermer.push(app.close?.({ force: true }));
    for (const app of foundry.applications?.instances?.values?.() ?? []) {
      if (app.hasFrame && app.rendered) fermer.push(app.close?.({ force: true }));
    }
    await Promise.allSettled(fermer);
  });
}

/** Retire les notifications affichées ou en file d'une session : un essai qui les compte ne voit que les siennes. */
export async function viderNotifications(page) {
  await page.evaluate(() => { ui.notifications?.clear?.(); });
}

/**
 * Remise propre au module d'essai (api.remiseAZero, si elle existe) dans la page d'un joueur : seul l'état gardé en
 * mémoire y compte. Un module d'essai qui y écrit des documents sans regarder `game.user.isGM` est refusé par Foundry :
 * l'échec n'arrête rien, son message est rendu (null si tout va bien).
 */
export async function remettreModuleEssai(page, moduleEssai, { limite = 5000 } = {}) {
  return page.evaluate(async ({ moduleEssai, limite }) => {
    const api = game.modules.get(moduleEssai)?.api;
    if (!api?.remiseAZero) return null;
    let minuterie;
    try {
      return await Promise.race([
        (async () => { await api.remiseAZero(); return null; })(),
        new Promise((r) => { minuterie = setTimeout(() => r(`pas finie après ${limite} ms`), limite); }),
      ]);
    } catch (e) {
      return String(e?.message ?? e);
    } finally {
      clearTimeout(minuterie);
    }
  }, { moduleEssai, limite });
}

/**
 * Remise à zéro de toutes les sessions ouvertes, sans reconnexion : fenêtres fermées partout, monde remis par le MJ
 * (remettreAZero), état du module d'essai remis chez les autres, puis notifications et attentes de repos oubliées.
 * @param {{ page }} mj session MJ
 * @param {Iterable<{ page, utilisateur?: string }>} sessions sessions ouvertes (celle du MJ comprise ou non)
 * @param {object} [o] options de remettreAZero, et `avertir(ligne)` : reçoit l'échec d'une remise chez un joueur
 */
export async function remettreSessionsAZero(mj, sessions, { moduleEssai = null, toutSupprimer, avertir = console.warn } = {}) {
  const toutes = new Set([mj, ...sessions]);
  for (const s of toutes) await fermerFenetres(s.page);
  const bilan = await remettreAZero(mj.page, { moduleEssai, toutSupprimer });
  for (const s of toutes) {
    if (s !== mj && moduleEssai) {
      const echec = await remettreModuleEssai(s.page, moduleEssai);
      if (echec) avertir(`[banc] ${moduleEssai} : remiseAZero en échec chez ${s.utilisateur} (écrire seulement si game.user.isGM) : ${echec}`);
    }
    await viderNotifications(s.page);
    // Un gestionnaire resté en attente (dialogue fermé sans réponse) ne bloque pas l'essai suivant.
    await oublierAttentes(s.page);
  }
  return bilan;
}

/**
 * Remise à zéro par l'API entre deux essais (session MJ) : d'abord la remise propre au module d'essai
 * (game.modules.get(moduleEssai).api.remiseAZero, si elle existe), puis la suppression des documents marqués
 * (flags.world.banc) du monde et de ceux marqués dans les scènes et acteurs gardés, et de tous les documents des
 * collections `toutSupprimer` (par défaut les combats). Rend ce qui a été supprimé, par collection.
 */
export async function remettreAZero(page, { moduleEssai = null, toutSupprimer = ['combats'] } = {}) {
  return page.evaluate(async ({ moduleEssai, toutSupprimer, portee, cle }) => {
    const bilan = {};
    const api = moduleEssai ? game.modules.get(moduleEssai)?.api : null;
    if (api?.remiseAZero) await api.remiseAZero();

    const marque = (doc) => Boolean(doc.flags?.[portee]?.[cle]);
    for (const nom of toutSupprimer) {
      const collection = game[nom];
      if (!collection?.size) continue;
      bilan[nom] = collection.size;
      await collection.documentClass.deleteDocuments(collection.map((d) => d.id));
    }
    // Les combats d'abord (déjà faits), puis ce qui contient : jetons et objets marqués de documents gardés.
    for (const scene of game.scenes) {
      if (marque(scene)) continue;
      const ids = scene.tokens.filter(marque).map((t) => t.id);
      if (ids.length) { await scene.deleteEmbeddedDocuments('Token', ids); bilan.tokens = (bilan.tokens ?? 0) + ids.length; }
    }
    for (const acteur of game.actors) {
      if (marque(acteur)) continue;
      const ids = acteur.items.filter(marque).map((i) => i.id);
      if (ids.length) { await acteur.deleteEmbeddedDocuments('Item', ids); bilan.objetsEmbarques = (bilan.objetsEmbarques ?? 0) + ids.length; }
    }
    const collections = ['combats', 'messages', 'actors', 'items', 'journal', 'scenes', 'tables', 'macros', 'cards', 'playlists', 'folders'];
    for (const nom of collections) {
      const collection = game[nom];
      if (!collection) continue;
      const ids = collection.filter(marque).map((d) => d.id);
      if (!ids.length) continue;
      await collection.documentClass.deleteDocuments(ids);
      bilan[nom] = (bilan[nom] ?? 0) + ids.length;
    }
    return bilan;
  }, { moduleEssai, toutSupprimer, portee: PORTEE_MARQUE, cle: CLE_MARQUE });
}
