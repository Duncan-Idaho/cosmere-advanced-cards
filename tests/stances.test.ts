import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import * as stances from '../src/features/stances';

let values: Map<string, unknown>;
let registered: Map<string, { default: unknown; onChange?: () => void }>;
let on: Map<string, (...args: unknown[]) => void>;
let once: Map<string, () => void>;
let activeGM: { isSelf: boolean } | null;
let redraw: ReturnType<typeof vi.fn>;

beforeEach(() => {
  values = new Map();
  registered = new Map();
  on = new Map();
  once = new Map();
  activeGM = { isSelf: true };
  redraw = vi.fn();
  vi.stubGlobal('game', {
    users: {
      get activeGM() {
        return activeGM;
      },
    },
    settings: {
      register: (namespace: string, key: string, data: { default: unknown }) =>
        registered.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(key) ?? registered.get(`${namespace}.${key}`)!.default,
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => void) => on.set(name, callback),
    once: (name: string, callback: () => void) => once.set(name, callback),
  });
  vi.stubGlobal('canvas', { tokens: { placeables: [{ renderFlags: { set: redraw } }] } });
  stances.register();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const effect = (id: string, { active = true, modality = 'stance' } = {}) => ({
  active,
  parent: { system: { id, modality } },
});

type Effect = ReturnType<typeof effect>;

/** La classe d'acteur : un accesseur hérité, comme celui de Foundry. */
function actorClass() {
  class Base {
    temporary: Effect[] = [];
    mode: string | undefined;
    effects: Effect[] = [];
    get temporaryEffects() {
      return [...this.temporary];
    }
    getMode() {
      return this.mode;
    }
    allApplicableEffects() {
      return this.effects;
    }
  }
  return class extends Base {};
}

function iconActor() {
  const Actor = actorClass();
  vi.stubGlobal('CONFIG', { Actor: { documentClass: Actor } });
  once.get('setup')!();
  return new Actor();
}

let uuid = 0;
function combatant(mode?: string) {
  const actor = {
    uuid: `Actor.${uuid++}`,
    getMode: () => mode,
    setMode: vi.fn(async () => {}),
    allApplicableEffects: () => [],
  };
  return { actor };
}

const deleteCombat = async (combatants: unknown[]) => {
  on.get('deleteCombat')!({ combatants });
  await new Promise((resolve) => setTimeout(resolve));
};

describe('postures', () => {
  it('inscrit ses réglages de monde, activés par défaut, traduits', () => {
    expect(features.stances).toBe(stances);
    expect([...registered.keys()]).toEqual([
      'cosmere-advanced-cards.stances',
      'cosmere-advanced-cards.stancesEndWithCombat',
      'cosmere-advanced-cards.stancesRolls',
      'cosmere-advanced-cards.stancesVigilant',
      'cosmere-advanced-cards.stancesPositions',
      'cosmere-advanced-cards.stancesStoneCost',
    ]);
    for (const [key, data] of registered) {
      expect(data.default).toBe(true);
      const [namespace, setting] = key.split('.');
      for (const lang of [en, fr] as Record<string, string>[]) {
        expect(lang[`${namespace}.settings.${setting}.name`]).toBeTruthy();
        expect(lang[`${namespace}.settings.${setting}.hint`]).toBeTruthy();
      }
    }
  });

  it('lit la posture courante du système', () => {
    const read = (mode?: string) => stances.currentStance({ getMode: () => mode });
    for (const stance of stances.STANCES) expect(read(stance)).toBe(stance);
    expect(read('end-stance')).toBeNull();
    expect(read(undefined)).toBeNull();
  });

  describe('prise de posture avec le Handbook', () => {
    const use = (
      { id = 'flame-stance', modality = '' as string | null } = {},
      talent: object | null = { type: 'talent', system: { id: 'flamestance', modality: 'stance' } },
    ) => {
      const { actor } = combatant();
      on.get('cosmere-rpg.useItem')!({
        type: 'action',
        system: { id, modality },
        parent: talent,
        actor,
      });
      return actor.setMode.mock.calls;
    };

    it.each(['', null])('prend la posture du talent si l’action n’a pas de modalité (%o)', (m) => {
      expect(use({ modality: m })).toEqual([['stance', 'flamestance']]);
    });

    it('même identifiant que le talent', () => {
      const talent = { type: 'talent', system: { id: 'vigilant-stance', modality: 'stance' } };
      expect(use({ id: 'vigilant-stance' }, talent)).toEqual([['stance', 'vigilant-stance']]);
    });

    it('laisse faire le système quand l’action porte la modalité', () => {
      expect(use({ modality: 'stance' })).toEqual([]);
    });

    it('ignore une autre action du talent, un autre talent, une action seule', () => {
      expect(use({ id: 'some-reaction' })).toEqual([]);
      expect(use({}, { type: 'talent', system: { id: 'flamestance', modality: null } })).toEqual(
        [],
      );
      expect(use({}, null)).toEqual([]);
    });

    it('ne fait rien si le réglage est coupé', () => {
      values.set('stances', false);
      expect(use()).toEqual([]);
    });
  });

  describe('icône', () => {
    it('ajoute l’effet de la posture courante, et lui seul', () => {
      const actor = iconActor();
      const other = effect('poisoned', { modality: '' });
      const flame = effect('flamestance');
      actor.temporary = [other];
      actor.effects = [flame, effect('ironstance'), effect('flamestance', { active: false })];

      actor.mode = 'flamestance';
      expect(actor.temporaryEffects).toEqual([other, flame]);
      actor.mode = 'end-stance';
      expect(actor.temporaryEffects).toEqual([other]);
    });

    it('change avec la posture et ne double pas un effet déjà temporaire', () => {
      const actor = iconActor();
      const iron = effect('ironstance');
      actor.effects = [effect('flamestance', { active: false }), iron];
      actor.temporary = [iron];
      actor.mode = 'ironstance';
      expect(actor.temporaryEffects).toEqual([iron]);
    });

    it('réglage désactivé : la liste du système', () => {
      const actor = iconActor();
      actor.effects = [effect('flamestance')];
      actor.mode = 'flamestance';
      values.set('stances', false);
      expect(actor.temporaryEffects).toEqual([]);
    });

    it('V14 : l’effet de la posture courante compte comme temporaire, et lui seul', () => {
      class Effect {
        active = true;
        constructor(readonly parent: object) {}
        get isTemporary() {
          return false;
        }
      }
      const Actor = actorClass();
      vi.stubGlobal('CONFIG', {
        Actor: { documentClass: Actor },
        ActiveEffect: { documentClass: Effect },
      });
      Object.assign(game, { release: { generation: 14 } });
      once.get('setup')!();
      const actor = new Actor();
      const item = (id: string) => ({ system: { id, modality: 'stance' }, actor });
      const flame = new Effect(item('flamestance'));
      const iron = new Effect(item('ironstance'));
      actor.effects = [flame, iron] as never;
      actor.mode = 'flamestance';

      expect([flame.isTemporary, iron.isTemporary]).toEqual([true, false]);
      values.set('stances', false);
      expect(flame.isTemporary).toBe(false);
    });

    it('redessine les jetons quand le réglage change', () => {
      registered.get('cosmere-advanced-cards.stances')!.onChange!();
      expect(redraw).toHaveBeenCalledWith({ redrawEffects: true });
    });
  });

  describe('fin du combat', () => {
    it('met fin à la posture des combattants en posture, une fois par acteur', async () => {
      const inStance = combatant('vinestance');
      const ended = combatant('end-stance');
      const none = combatant();
      await deleteCombat([inStance, inStance, ended, none, { actor: null }]);
      expect(inStance.actor.setMode.mock.calls).toEqual([['stance', 'end-stance']]);
      expect(ended.actor.setMode).not.toHaveBeenCalled();
      expect(none.actor.setMode).not.toHaveBeenCalled();
    });

    it('l’échec d’un acteur n’empêche pas les suivants', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const failing = combatant('flamestance');
      failing.actor.setMode.mockRejectedValue(new Error('refus'));
      const next = combatant('windstance');
      await deleteCombat([failing, next]);
      expect(next.actor.setMode).toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it.each([
      ['un autre MJ est le MJ actif', () => (activeGM = { isSelf: false })],
      ['aucun MJ', () => (activeGM = null)],
      ['fin avec le combat désactivée', () => values.set('stancesEndWithCombat', false)],
      ['postures désactivées', () => values.set('stances', false)],
    ])('ne fait rien : %s', async (_, arrange) => {
      arrange();
      const inStance = combatant('flamestance');
      await deleteCombat([inStance]);
      expect(inStance.actor.setMode).not.toHaveBeenCalled();
    });
  });
});
