// @vitest-environment jsdom
// Restrained, Empowered, Disoriented et Prone (#67) : ce que chaque état apporte, puis les hooks du système avec une
// posture.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import * as conditions from '../src/features/conditions';
import { conditionSources } from '../src/features/conditions/rolls';
import * as stances from '../src/features/stances';
import { registerRollSources, type RollContext, type RollItem } from '../src/roll-sources';
import { fakeRoll, openDialog } from './roll-doubles';

let hooks: Map<string, (...args: unknown[]) => unknown>;
let settings: Map<string, unknown>;
let targets: Set<unknown>;

const actor = (...statuses: string[]) => ({
  getMode: () => null as string | null,
  items: [{ name: 'Flame', system: { id: 'flamestance', modality: 'stance' } }],
  statuses: new Set(statuses),
  appliedEffects: [],
});

const token = (prone: boolean, hidden = false) => ({
  actor: actor(...(prone ? ['prone'] : [])),
  document: { hidden },
});

const weapon = (type: string): RollItem => ({
  system: { id: 'strike' },
  parent: { system: { attack: { type } } },
});
const MELEE = weapon('melee');

beforeEach(() => {
  hooks = new Map();
  settings = new Map();
  targets = new Set();
  const lookup = (key: string) => (en as Record<string, string>)[key] ?? key;
  vi.stubGlobal('game', {
    i18n: {
      localize: lookup,
      format: (key: string, data: Record<string, string> = {}) =>
        lookup(key).replace(/\{(\w+)\}/g, (_, name: string) => data[name]!),
    },
    settings: {
      register: (_: string, key: string, data: { default: unknown }) =>
        settings.set(key, data.default),
      get: (_: string, key: string) => settings.get(key),
    },
    user: { targets },
  });
  vi.stubGlobal('CONFIG', {
    COSMERE: {
      statuses: Object.fromEntries(
        ['restrained', 'empowered', 'disoriented', 'prone'].map((id) => [
          id,
          { label: id[0]!.toUpperCase() + id.slice(1) },
        ]),
      ),
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
    once: () => {},
  });
});

afterEach(() => vi.unstubAllGlobals());

const sources = (context: Partial<RollContext>, ...statuses: string[]) =>
  conditionSources({
    actor: actor(...statuses),
    skill: 'inm',
    isAttack: false,
    opportunity: null,
    ...context,
  });
const key = (name: string) => `cosmere-advanced-cards.rolls.conditions.${name}`;

describe('états de l’acteur', () => {
  it('sans état : rien', () => {
    expect(sources({})).toEqual([]);
  });

  it('Restrained : désavantage sur tout test, avec le rappel', () => {
    for (const skill of ['inm', 'prc', null]) {
      expect(sources({ skill }, 'restrained')).toEqual([
        { name: 'Restrained', mode: 'disadvantage', message: key('restrained') },
      ]);
    }
  });

  it('Empowered : avantage sur tout test', () => {
    expect(sources({}, 'empowered')).toEqual([{ name: 'Empowered', mode: 'advantage' }]);
  });

  it('Disoriented : désavantage en Perception, simple message ailleurs', () => {
    expect(sources({ skill: 'prc' }, 'disoriented')).toEqual([
      { name: 'Disoriented', mode: 'disadvantage' },
    ]);
    for (const skill of ['inm', null]) {
      expect(sources({ skill }, 'disoriented')).toEqual([
        { name: 'Disoriented', message: key('disoriented') },
      ]);
    }
  });
});

describe('Prone sur les cibles', () => {
  const attack = (item: RollItem = MELEE) => sources({ isAttack: true, item });
  const aim = (...tokens: unknown[]) => tokens.forEach((one) => targets.add(one));
  const advantage = [{ name: 'Prone', mode: 'advantage' }];

  it('sans cible, ou aucune à terre : rien', () => {
    expect(attack()).toEqual([]);
    aim(token(false));
    expect(attack()).toEqual([]);
  });

  it('toutes à terre, mêlée ou mains nues : avantage', () => {
    aim(token(true), token(true));
    expect(attack()).toEqual(advantage);
    for (const id of ['unarmed-attack', 'strike-unarmed']) {
      expect(attack({ system: { id } })).toEqual(advantage);
    }
  });

  it('une partie seulement : message', () => {
    aim(token(true), token(false));
    expect(attack()).toEqual([{ name: 'Prone', message: key('proneSome') }]);
  });

  const described = (value: string): RollItem => ({ system: { description: { value } } });

  it('action sans type, dont rien ne parle de portée : de mêlée', () => {
    aim(token(true));
    expect(attack({ system: {} })).toEqual(advantage);
    expect(attack(described('<p>Attack +3, reach 5 ft.</p>'))).toEqual(advantage);
  });

  it('action sans type qui parle de portée : message, pas d’avantage', () => {
    aim(token(true));
    for (const text of ['range 80/320 ft', 'Ranged attack', 'Portée 6 m', 'Attaque à distance']) {
      expect(attack(described(`<p>${text}</p>`))).toEqual([
        { name: 'Prone', message: key('proneUnknown') },
      ]);
    }
  });

  it('arme à distance : message, pas d’avantage', () => {
    aim(token(true));
    expect(attack(weapon('ranged'))).toEqual([{ name: 'Prone', message: key('proneRanged') }]);
  });

  it('hors attaque, ou un soin : rien', () => {
    aim(token(true));
    expect(sources({ item: MELEE })).toEqual([]);
    expect(attack({ system: { damage: { type: 'heal' } } })).toEqual([]);
  });

  it('un jeton caché ne révèle pas son état', () => {
    aim(token(true, true));
    expect(attack()).toEqual([]);
    aim(token(true));
    expect(attack()).toEqual([{ name: 'Prone', message: key('proneSome') }]);
  });
});

describe('par les hooks du système', () => {
  beforeEach(() => {
    stances.register();
    conditions.register();
    registerRollSources();
  });

  function card(roll: { options: object }) {
    const html = document.createElement('div');
    html.innerHTML = '<div class="chat-card"></div>';
    for (const feature of [stances, conditions]) {
      feature.onRenderCard({ rolls: [roll] } as never, html);
    }
    return [...html.querySelectorAll('.cac-roll-source')].map((line) => line.textContent);
  }

  function skillRoll(roller: object) {
    vi.stubGlobal('ChatMessage', { getSpeakerActor: () => roller });
    const roll = fakeRoll({ advantageMode: 'none' });
    hooks.get('cosmere-rpg.preSkillRoll')!(roll, roller, {
      data: { skill: { id: 'inm' }, context: 'Skill' },
      messageData: { speaker: {} },
    });
    roll.evaluate();
    return roll;
  }

  it('Flamestance et Restrained s’annulent', () => {
    const roller = { ...actor('restrained'), getMode: () => 'flamestance' };
    const roll = skillRoll(roller);
    expect(roll.options.advantageMode).toBe('none');
    expect(card(roll)).toEqual([
      'Flame: its advantage cancels a disadvantage.',
      'Restrained: its disadvantage cancels an advantage.',
      'Restrained: the disadvantage does not apply to a test to escape; remove it in that case.',
    ]);
  });

  it('réglage coupé : aucun état n’agit', () => {
    settings.set('conditions', false);
    const roll = skillRoll(actor('restrained', 'empowered', 'disoriented'));
    expect(roll.options.advantageMode).toBe('none');
    expect(card(roll)).toEqual([]);
  });

  it('attaque avec fenêtre : la frappe d’une arme contre une cible à terre', () => {
    targets.add(token(true));
    const options = { skillTest: { skill: 'lwp' } as { cacSources?: unknown } };
    const item = { ...MELEE, actor: actor() };
    hooks.get('cosmere-rpg.preAttackRollConfiguration')!(options, item);
    const dialog = openDialog(hooks, {}, { test: options.skillTest });
    expect(dialog.app.data.skillTest.advantageMode).toBe('advantage');
    expect(dialog.note()).toContain('Prone');
  });

  it('attaque sans fenêtre : l’action jetée donne le type', () => {
    targets.add(token(true));
    const roll = fakeRoll({ advantageMode: 'none' });
    const item = { ...MELEE, actor: actor() };
    hooks.get('cosmere-rpg.preAttackRoll')!(roll, item, {
      data: { skill: { id: 'lwp' }, context: 'Attack' },
    });
    roll.evaluate();
    expect(roll.options.advantageMode).toBe('advantage');
    expect(card(roll)).toEqual(['Prone: advantage on the d20.']);
  });
});
