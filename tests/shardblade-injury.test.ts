// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import * as shardblade from '../src/features/shardblade-injury';
import { rollShardbladeInjury, TABLE_UUID } from '../src/features/shardblade-injury/roll';
import { addSheetButton } from '../src/features/shardblade-injury/sheet';

const ID = 'cosmere-advanced-cards';
const SYSTEM_TABLE = 'Compendium.cosmere-rpg.tables.RollTable.system';

const entry = (low: number, high: number, flags: object = {}) => ({
  range: [low, high] as [number, number],
  flags: { 'cosmere-rpg': flags },
  toObject: () => ({ range: [low, high], flags: {}, img: `icon-${low}.webp` }),
});

// La table du livre n'a pas de données de blessure ; celle du système a le type et la formule de la durée.
const bookTable = (picked: number) => {
  const results = [entry(16, 100), entry(1, 15), entry(-100, 0)];
  return {
    results,
    draw: vi.fn(async ({ roll }: { roll: object }) => ({ roll, results: [results[picked]!] })),
  };
};
const systemTable = {
  results: [
    entry(-100, -6, { 'injury-data': { type: 'death' } }),
    entry(-5, 0, { 'injury-data': { type: 'permanent_injury' } }),
    entry(16, 100, { 'injury-data': { type: 'flesh_wound', durationFormula: '1' } }),
  ],
};

let hooks: { call: ReturnType<typeof vi.fn>; callAll: ReturnType<typeof vi.fn> };
let created: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.fn>;
let book: ReturnType<typeof bookTable> | null;
let formulas: string[];

beforeEach(() => {
  formulas = [];
  hooks = { call: vi.fn(() => true), callAll: vi.fn() };
  created = vi.fn();
  warn = vi.fn();
  book = bookTable(1);
  class RollStub {
    total = 1;
    constructor(public formula: string) {
      formulas.push(formula);
    }
    evaluate() {
      return Promise.resolve(this);
    }
  }
  vi.stubGlobal('Hooks', hooks);
  vi.stubGlobal('foundry', { dice: { Roll: RollStub } });
  vi.stubGlobal('CONFIG', { COSMERE: { injury: { durationTable: SYSTEM_TABLE } } });
  vi.stubGlobal('fromUuid', async (uuid: string) =>
    uuid === TABLE_UUID ? book : uuid === SYSTEM_TABLE ? systemTable : null,
  );
  vi.stubGlobal('ChatMessage', { create: created, getSpeaker: () => ({ actor: 'a' }) });
  vi.stubGlobal('ui', { notifications: { warn } });
  vi.stubGlobal('game', {
    user: { id: 'u' },
    i18n: { localize: (key: string) => key },
    modules: new Map([['cosmere-rpg-stormlight-handbook', { active: true }]]),
    settings: { register: vi.fn(), get: () => true },
  });
});
afterEach(() => vi.unstubAllGlobals());

const actor = { system: { injuryRollBonus: 2, injuries: { value: 1 } } };
const sent = () =>
  created.mock.calls[0]![0] as {
    flags: { 'cosmere-rpg': { injury: { details: { flags: Record<string, unknown> } } } };
    rolls: { formula: string }[];
  };

describe('jet de blessure de Shardblade', () => {
  it('lance sans la déflexion : le dé, le bonus et −5 par blessure', async () => {
    await rollShardbladeInjury(actor);
    expect(formulas[0]).toBe('1d20 + 2 + -5');
  });

  it('une blessure permanente : la carte du système, sans jet de durée', async () => {
    await rollShardbladeInjury(actor);
    const message = sent();
    expect(message.flags['cosmere-rpg']).toMatchObject({
      message: { type: 'injury' },
      injury: {
        details: { flags: { 'cosmere-rpg': { 'injury-data': { type: 'permanent_injury' } } } },
      },
    });
    expect(message.rolls).toEqual([]);
  });

  it('une plaie : la durée vient de la table du système', async () => {
    book = bookTable(0);
    await rollShardbladeInjury(actor);
    expect(sent().flags['cosmere-rpg'].injury.details.flags['cosmere-rpg']).toEqual({
      'injury-data': { type: 'flesh_wound', durationFormula: '1' },
    });
    expect(sent().rolls.map((roll) => roll.formula)).toEqual(['1']);
  });

  it('la mort : sans jet de durée', async () => {
    book = bookTable(2);
    await rollShardbladeInjury(actor);
    expect(sent().flags['cosmere-rpg'].injury.details.flags['cosmere-rpg']).toEqual({
      'injury-data': { type: 'death' },
    });
    expect(sent().rolls).toEqual([]);
  });

  it('passe par les hooks du système, et un veto arrête le jet', async () => {
    await rollShardbladeInjury(actor);
    expect(hooks.call).toHaveBeenCalledWith(
      'cosmere-rpg.preInjuryTypeRoll',
      expect.anything(),
      actor,
    );
    expect(hooks.callAll).toHaveBeenCalledWith(
      'cosmere-rpg.injuryTypeRoll',
      expect.anything(),
      expect.anything(),
      actor,
    );
    created.mockClear();
    hooks.call.mockReturnValue(false);
    await rollShardbladeInjury(actor);
    expect(created).not.toHaveBeenCalled();
  });

  it('sans la table du Handbook, le dit et ne fait rien', async () => {
    book = null;
    await expect(rollShardbladeInjury(actor)).rejects.toThrow();
    expect(warn).toHaveBeenCalledWith(`${ID}.shardbladeInjury.noTable`);
    expect(created).not.toHaveBeenCalled();
  });
});

describe('fonction', () => {
  it('n’est active qu’avec le Handbook', () => {
    expect(shardblade.isActive()).toBe(true);
    (game as unknown as { modules: Map<string, unknown> }).modules.set(
      'cosmere-rpg-stormlight-handbook',
      { active: false },
    );
    expect(shardblade.isActive()).toBe(false);
  });

  it('a ses textes en anglais et en français', () => {
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of [
        `${ID}.settings.shardbladeInjury.name`,
        `${ID}.settings.shardbladeInjury.hint`,
        `${ID}.shardbladeInjury.tooltip`,
        `${ID}.shardbladeInjury.noTable`,
        `${ID}.shardbladeInjury.failed`,
        `${ID}.zeroHealth.injuryShardblade`,
      ]) {
        expect(lang[key], key).toBeTruthy();
      }
    }
  });
});

describe('bouton de la fiche', () => {
  const sheet = () => {
    const element = document.createElement('div');
    element.innerHTML =
      '<div class="controls"><a role="button" data-action="roll-injury"></a></div>';
    return { actor, element };
  };

  it('se pose après celui du système, une seule fois', () => {
    const app = sheet();
    addSheetButton(app);
    addSheetButton(app);
    const buttons = app.element.querySelectorAll('.cac-shardblade-injury');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.previousElementSibling!.getAttribute('data-action')).toBe('roll-injury');
  });

  it('est reposé quand un composant se redessine', () => {
    const app = sheet();
    addSheetButton(app);
    app.element.innerHTML =
      '<div class="controls"><a role="button" data-action="roll-injury"></a></div>';
    app.element.dispatchEvent(new CustomEvent('render'));
    expect(app.element.querySelectorAll('.cac-shardblade-injury')).toHaveLength(1);
  });
});
