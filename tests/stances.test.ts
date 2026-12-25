import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import * as stances from '../src/features/stances';
import { enteredStance } from '../src/features/stances/entered';
import { cesDouble } from './ces-double';

let values: Map<string, unknown>;
let registered: Map<string, { default: unknown; onChange?: () => void }>;
let once: Map<string, () => void>;
let redraw: ReturnType<typeof vi.fn>;

beforeEach(() => {
  values = new Map();
  registered = new Map();
  once = new Map();
  redraw = vi.fn();
  vi.stubGlobal('game', {
    modules: cesDouble().modules,
    settings: {
      register: (namespace: string, key: string, data: { default: unknown }) =>
        registered.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(key) ?? registered.get(`${namespace}.${key}`)!.default,
    },
  });
  vi.stubGlobal('Hooks', {
    on: () => {},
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
    uuid = 'Actor.icon';
    mode: string | undefined;
    effects: Effect[] = [];
    get temporaryEffects() {
      return [...this.temporary];
    }
    get stance() {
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

describe('postures', () => {
  it('inscrit ses réglages de monde, activés par défaut, traduits', () => {
    expect(features.stances).toBe(stances);
    expect([...registered.keys()]).toEqual([
      'cosmere-advanced-cards.stances',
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

  describe('posture qu’un usage fait prendre', () => {
    const talentOf = (id: string, modality: string | null = 'stance') => ({
      type: 'talent',
      system: { id, modality },
    });
    const use = (id: string, modality: string | null, parent: object | null = null) =>
      enteredStance({ type: 'action', system: { id, modality }, parent });

    it('l’action qui porte la modalité, sauf End Stance', () => {
      expect(use('flamestance', 'stance')).toBe('flamestance');
      expect(use('end-stance', 'stance')).toBeNull();
    });

    it.each(['', null])('l’action d’un talent, sans modalité (%o)', (modality) => {
      expect(use('flame-stance', modality, talentOf('flamestance'))).toBe('flamestance');
      expect(use('vigilant-stance', modality, talentOf('vigilant-stance'))).toBe('vigilant-stance');
    });

    it('ignore une autre action du talent, un autre talent, une action seule', () => {
      expect(use('some-reaction', '', talentOf('flamestance'))).toBeNull();
      expect(use('flame-stance', '', talentOf('flamestance', null))).toBeNull();
      expect(use('flame-stance', '')).toBeNull();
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
});
