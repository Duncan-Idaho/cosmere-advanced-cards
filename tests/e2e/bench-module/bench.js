/* global Hooks, game, canvas, ui, CONFIG, ChatMessage, document */
// Module du banc, toujours actif : l'attente du repos (repos.mjs, copie du kit) et la remise à zéro. Les essais se
// servent des mêmes personnages, dont ils changent les données : la remise à zéro rend à chaque document l'état relevé
// à la fin de la mise en place, et supprime ce qui n'y était pas.
import { suivreHooks } from './repos.mjs';

const quiet = suivreHooks();

const ID = 'cac-banc';
const MODULES = ['cosmere-advanced-cards', 'cosmere-enhanced-system'];
/** Ce qu'un essai change d'un acteur ou d'un jeton gardé. */
const ACTOR_FIELDS = ['name', 'system', 'flags', 'ownership'];
const TOKEN_FIELDS = ['x', 'y', 'elevation', 'disposition', 'hidden'];
/** La vision de la scène et son éclairage. */
const SCENE_FIELDS = ['tokenVision', 'environment'];

/** L'état de cette page à son chargement. */
let page;

/** Les réglages de notre module et du socle. */
const ownSettings = () =>
  [...game.settings.settings.values()].filter(({ namespace }) => MODULES.includes(namespace));

const pick = (data, fields) => Object.fromEntries(fields.map((field) => [field, data[field]]));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Fin de la mise en place (MJ) : le monde de départ, gardé dans un réglage pour survivre aux rechargements. */
async function remember() {
  // Les messages de la mise en place aussi : le premier essai part du même état que les suivants.
  await quiet.attendre(2_000);
  await ChatMessage.deleteDocuments([], { deleteAll: true });
  await game.settings.set(ID, 'start', {
    paused: game.paused,
    actors: game.actors.map((actor) => actor.toObject()),
    tokens: game.scenes.active.tokens.map((token) => token.toObject()),
    scene: pick(game.scenes.active.toObject(), SCENE_FIELDS),
    settings: Object.fromEntries(
      ownSettings().map(({ namespace, key }) => [
        `${namespace}.${key}`,
        game.settings.get(namespace, key),
      ]),
    ),
  });
}

/** Le mode du chat : `core.rollMode` en V13 ; en V14, `core.messageMode`, seul réglage qui le change vraiment. */
const chatMode = () => (game.release.generation < 14 ? 'rollMode' : 'messageMode');

async function resetSettings(start) {
  for (const { namespace, key, scope } of ownSettings()) {
    if (scope === 'world' && !game.user.isGM) continue;
    const value = start.settings[`${namespace}.${key}`];
    if (same(game.settings.get(namespace, key), value)) continue;
    await game.settings.set(namespace, key, value);
  }
  const mode = chatMode();
  if (game.settings.get('core', mode) !== page.chatMode) {
    await game.settings.set('core', mode, page.chatMode);
  }
}

/** Supprime les documents embarqués absents de l'état de départ. */
async function removeAdded(parent, type, collection, start) {
  const known = new Set(start.map((data) => data._id));
  const added = collection.filter((document) => !known.has(document.id)).map(({ id }) => id);
  if (added.length) await parent.deleteEmbeddedDocuments(type, added);
}

async function resetWorld(start) {
  if (game.combats.size) {
    await game.combats.documentClass.deleteDocuments(game.combats.map(({ id }) => id));
  }
  const scene = game.scenes.active;
  if (!same(pick(scene.toObject(), SCENE_FIELDS), start.scene)) {
    await scene.update(start.scene, { recursive: false });
  }
  await removeAdded(scene, 'Token', scene.tokens, start.tokens);
  const moved = start.tokens
    .map((data) => ({ _id: data._id, ...pick(data, TOKEN_FIELDS) }))
    .filter(
      (data) => !same(pick(scene.tokens.get(data._id), TOKEN_FIELDS), pick(data, TOKEN_FIELDS)),
    );
  if (moved.length) await scene.updateEmbeddedDocuments('Token', moved, { animate: false });

  for (const actor of [...game.actors]) {
    const data = start.actors.find(({ _id }) => _id === actor.id);
    if (!data) {
      await actor.delete();
      continue;
    }
    await removeAdded(actor, 'Item', actor.items, data.items);
    const fields = pick(data, ACTOR_FIELDS);
    if (!same(pick(actor.toObject(), ACTOR_FIELDS), fields)) {
      await actor.update(fields, { recursive: false });
    }
    // Après les données : le système et les modules posent des états quand elles changent.
    await quiet.attendre(2_000);
    await removeAdded(actor, 'ActiveEffect', actor.effects, data.effects);
  }
  if (game.paused !== start.paused) game.togglePause(start.paused, { broadcast: true });
  // Les messages de ces changements aussi.
  await quiet.attendre(2_000);
  await ChatMessage.deleteDocuments([], { deleteAll: true });
}

/** Ce que la page garde en mémoire, comme après un chargement : dés, cibles, sélection, fiches, vue, barre latérale. */
function resetPage() {
  CONFIG.Dice.randomUniform = page.randomUniform;
  for (const token of [...game.user.targets]) token.setTarget?.(false, { releaseOthers: false });
  game.user.targets.clear();
  document.activeElement?.blur();
  ui.sidebar.changeTab('chat', 'primary');
  if (ui.sidebar.expanded !== page.expanded) ui.sidebar.toggleExpanded(page.expanded);
  // Une fiche se rouvre sur son dernier onglet : la prochaine sera neuve.
  for (const actor of game.actors) actor._sheet = null;
  if (!canvas.ready) return;
  canvas.tokens.releaseAll();
  if (page.view) canvas.pan(page.view);
}

/** Appelée par le kit après chaque essai, dans chaque session : le MJ d'abord. */
async function remiseAZero() {
  const start = game.settings.get(ID, 'start');
  resetPage();
  await quiet.attendre(2_000);
  await resetSettings(start);
  if (game.user.isGM) await resetWorld(start);
  // Un aller-retour au moins : ce que le MJ vient de changer est arrivé dans cette page.
  await quiet.attendre(2_000);
}

Hooks.once('init', () => {
  game.settings.register(ID, 'start', { scope: 'world', config: false, type: Object, default: {} });
  game.modules.get(ID).api = { remember, remiseAZero };
});

Hooks.once('ready', () => {
  page = {
    randomUniform: CONFIG.Dice.randomUniform,
    chatMode: game.settings.get('core', chatMode()),
    expanded: ui.sidebar.expanded,
    view: canvas.ready ? { ...canvas.scene._viewPosition } : null,
  };
});
