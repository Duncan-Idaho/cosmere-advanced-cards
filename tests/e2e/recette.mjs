/* global Actor, CONST, Scene, game, process */
// Recette en jeu : le monde que l'humain ouvre pour juger un travail (kit/BANCS.md, « Recette »).
//   npm run build && node tests/e2e/recette.mjs <fiche.json>
// `E2E_SYSTEM_MODULE`, `E2E_ENCOUNTERS_MODULE` : comme pour le banc, un dossier à la place de ce que sert l'instance, souvent en
// retard d'une version. `E2E_GENERATION` : 14 par défaut, la seule qui ait les zones.
import { pathToFileURL } from 'node:url';
import { recette } from './kit/recette.mjs';

const SYSTEM = 'cosmere-enhanced-system';
const HANDBOOK = 'cosmere-rpg-stormlight-handbook';
const PLAYER = 'Joueur';

/** Rien du contenu du Handbook n'est ici : des noms, et l'empreinte par laquelle le socle reconnaît l'action qui durcit. */
const HARDENED = 'adc2fb8c022d7caaebf58eaccd6c61f6a2b5cd7df3d46224e723d5b75b200fc7';
// La santé d'une illusion physique vient des rangs de `trs`.
const HERO = {
  powers: ['abr', 'adh', 'chs', 'grv', 'ill', 'prg', 'trs', 'tsn'],
  talents: [
    'Binding Strike',
    'Binding Shot',
    'Tension Parry',
    'Rigged Weaponry',
    'Multiplicative Lightweaving',
    'Physical Illusion',
    'Fine Control',
    'Adhesive Trap',
  ],
  weapons: ['Longsword', 'Shortbow'],
  other: [HARDENED],
};
const WEAVER = {
  powers: ['abr', 'adh', 'ill', 'trs'],
  talents: ['Physical Illusion', 'Adhesive Trap'],
  weapons: ['Longsword'],
  other: [],
};

export const OPTIONS = {
  module: 'cosmere-advanced-cards',
  generation: process.env.E2E_GENERATION ?? '14',
  liens: [
    'dist',
    ...[process.env.E2E_SYSTEM_MODULE, process.env.E2E_ENCOUNTERS_MODULE].filter(Boolean),
  ],
  modules: [SYSTEM, HANDBOOK, 'socketlib', 'lib-wrapper', 'cosmere-advanced-encounters'],
  mj: 'Gamemaster',
  joueurs: [PLAYER],
  preparer,
};

export async function preparer(page) {
  await page.evaluate(
    async ({ SYSTEM, HANDBOOK, PLAYER, HERO, WEAVER }) => {
      const { catalog } = game.modules.get(SYSTEM).api;
      const packs = game.packs.filter(
        ({ metadata }) => metadata.packageName === HANDBOOK && metadata.type === 'Item',
      );
      const indexes = await Promise.all(
        packs.map(async (pack) => ({
          pack,
          index: await pack.getIndex({ fields: ['system.id'] }),
        })),
      );
      const find = async (matches, wanted) => {
        for (const { pack, index } of indexes) {
          const entry = index.find(matches);
          if (entry) return (await pack.getDocument(entry._id)).toObject();
        }
        throw new Error(`absent du Handbook : ${wanted}`);
      };
      const itemsOf = ({ powers, talents, weapons, other }) =>
        Promise.all([
          ...powers.map((id) => find((one) => one.type === 'power' && one.system?.id === id, id)),
          ...talents.map((name) => find((one) => one.type === 'talent' && one.name === name, name)),
          ...weapons.map((name) => find((one) => one.type === 'weapon' && one.name === name, name)),
          ...other.map((print) =>
            find((one) => !!one.system?.id && catalog.fingerprint(one.system.id) === print, print),
          ),
        ]);

      const player = game.users.getName(PLAYER);
      const owned = { default: 0, [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER };
      const attributes = Object.fromEntries(
        ['str', 'spd', 'int', 'wil', 'awa', 'pre'].map((id) => [id, { value: 3 }]),
      );
      const pool = (value) => ({ value, max: { override: value, useOverride: true } });
      const resources = { hea: pool(30), foc: pool(8), inv: pool(12) };
      const hero = await Actor.create({
        name: 'Radieux',
        type: 'character',
        img: 'icons/svg/lightning.svg',
        ownership: owned,
        system: { attributes },
      });
      const ally = await Actor.create({
        name: 'Allié',
        type: 'character',
        img: 'icons/svg/shield.svg',
        ownership: owned,
        system: { attributes },
      });
      const guard = await Actor.create({
        name: 'Garde',
        type: 'adversary',
        system: { attributes },
      });
      const weaver = await Actor.create({
        name: 'Tisseuse',
        type: 'adversary',
        img: 'icons/svg/eye.svg',
        system: { attributes },
      });
      await player.update({ character: hero.id });
      await hero.createEmbeddedDocuments('Item', await itemsOf(HERO));
      await weaver.createEmbeddedDocuments('Item', await itemsOf(WEAVER));
      await guard.createEmbeddedDocuments(
        'Item',
        await itemsOf({ powers: [], talents: [], weapons: ['Longsword'], other: [] }),
      );
      const ranks = Object.fromEntries([
        ...HERO.powers.map((id) => [`system.skills.${id}.rank`, 3]),
        ['system.skills.lwp.rank', 2],
        ['system.skills.hwp.rank', 2],
      ]);
      for (const actor of [hero, weaver]) await actor.update({ ...ranks });
      for (const actor of [hero, ally, guard, weaver]) {
        // Le maximum d'abord : la valeur est bornée par lui.
        await actor.update({ 'system.resources': resources });
        await actor.update({ 'system.resources': resources });
        const weapons = actor.items.filter(({ type }) => type === 'weapon');
        await actor.updateEmbeddedDocuments(
          'Item',
          weapons.map(({ id }) => ({ _id: id, 'system.equipped': true })),
        );
      }
      // Blessé : le soin se voit.
      await ally.update({ 'system.resources.hea.value': 8 });

      const scene = await Scene.create({
        name: 'Recette',
        width: 2400,
        height: 1500,
        padding: 0,
        grid: { size: 100, distance: 5, units: 'ft' },
        tokenVision: false,
        initial: { x: 1200, y: 750, scale: 0.7 },
      });
      await scene.activate();
      const at = [
        [hero, 900, 700],
        [ally, 900, 900],
        [guard, 1000, 700],
        [weaver, 1600, 700],
      ];
      await scene.createEmbeddedDocuments(
        'Token',
        at.map(([actor, x, y]) => ({
          name: actor.name,
          actorId: actor.id,
          actorLink: true,
          texture: { src: actor.img },
          displayName: CONST.TOKEN_DISPLAY_MODES.ALWAYS,
          x,
          y,
        })),
      );
      await game.settings.set(SYSTEM, 'automation', { default: 'auto', rules: {} });
      if (game.paused) game.togglePause(false, { broadcast: true });
    },
    { SYSTEM, HANDBOOK, PLAYER, HERO, WEAVER },
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await recette(undefined, OPTIONS);
