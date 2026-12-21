import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import * as feature from '../src/features/surprised-weapons';

const ID = 'cosmere-advanced-cards';
type Hook = (...args: unknown[]) => unknown;

let hooks: Map<string, Hook>;
let mode: string;
let injuryMode: string;
let isGM: boolean;
let created: ReturnType<typeof vi.fn>;
let n = 0;

const weapon = (name: string, equipped = true, alwaysEquipped = false) => ({
  type: 'weapon',
  name,
  system: { equipped, alwaysEquipped },
  update: vi.fn(async () => {}),
});

function actor(
  name: string,
  { type = 'character', surprised = false, items = [] as unknown[] } = {},
) {
  return {
    uuid: `Actor.${name}`,
    id: name,
    name,
    type,
    statuses: new Set(surprised ? ['surprised'] : []),
    appliedEffects: [],
    items,
  };
}

const combat = (...actors: ReturnType<typeof actor>[]) => ({
  id: `combat-${(n += 1)}`,
  combatants: actors.map((a) => ({ actor: a })),
});

const start = async (c: ReturnType<typeof combat>) => {
  hooks.get('combatStart')!(c, { round: 1, turn: null });
  await new Promise((resolve) => setTimeout(resolve));
};

beforeEach(() => {
  hooks = new Map();
  mode = 'unequip';
  injuryMode = 'injury';
  isGM = true;
  created = vi.fn(async () => {});
  vi.stubGlobal('game', {
    settings: {
      register: vi.fn(),
      get: (_: string, key: string) => (key === 'surprisedWeapons' ? mode : injuryMode),
    },
    users: {
      get activeGM() {
        return { isSelf: isGM };
      },
    },
    i18n: { format: (key: string, data: object) => `${key} ${JSON.stringify(data)}` },
  });
  vi.stubGlobal('Hooks', { on: (name: string, cb: Hook) => hooks.set(name, cb) });
  vi.stubGlobal('ChatMessage', { create: created });
  feature.register();
});

describe('Surprised au lancement du combat', () => {
  it('range les armes tenues d’un personnage surpris, pas les autres', async () => {
    const sword = weapon('Épée');
    const spare = weapon('Dague', false);
    const natural = weapon('Poings', true, true);
    const armor = { type: 'armor', name: 'Cotte', system: { equipped: true }, update: vi.fn() };
    const hero = actor('Hero', { surprised: true, items: [sword, spare, natural, armor] });
    const calm = weapon('Lance');
    const other = actor('Other', { items: [calm] });
    await start(combat(hero, other));
    expect(sword.update).toHaveBeenCalledWith({ 'system.equipped': false });
    for (const untouched of [spare, natural, armor, calm])
      expect(untouched.update).not.toHaveBeenCalled();
    expect(created).toHaveBeenCalledTimes(1);
    const { content } = created.mock.calls[0]![0] as { content: string };
    expect(content).toContain('stowed');
    expect(content).toContain('Épée');
    expect(content).not.toContain('Other');
  });

  it('adversaire surpris : rappel seulement', async () => {
    const blade = weapon('Lame');
    await start(combat(actor('Garde', { type: 'adversary', surprised: true, items: [blade] })));
    expect(blade.update).not.toHaveBeenCalled();
    expect((created.mock.calls[0]![0] as { content: string }).content).toContain('remind');
  });

  it('rappel seulement : aucune arme touchée', async () => {
    mode = 'remind';
    const sword = weapon('Épée');
    await start(combat(actor('Hero', { surprised: true, items: [sword] })));
    expect(sword.update).not.toHaveBeenCalled();
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('rien : aucun effet', async () => {
    mode = 'none';
    const sword = weapon('Épée');
    await start(combat(actor('Hero', { surprised: true, items: [sword] })));
    expect(sword.update).not.toHaveBeenCalled();
    expect(created).not.toHaveBeenCalled();
  });

  it('personne de surpris : aucun message', async () => {
    await start(combat(actor('Hero', { items: [weapon('Épée')] })));
    expect(created).not.toHaveBeenCalled();
  });

  it('Surprised d’une blessure en mode combat, effet encore désactivé : compté', async () => {
    injuryMode = 'combat';
    const sword = weapon('Épée');
    const injury = {
      type: 'injury',
      effects: [{ statuses: new Set(['surprised']) }],
      system: {},
      name: 'x',
      update: vi.fn(),
    };
    await start(combat(actor('Hero', { items: [sword, injury] })));
    expect(sword.update).toHaveBeenCalled();
  });

  it('une seule exécution : le hook revenu, ou un client qui n’est pas le MJ actif', async () => {
    const sword = weapon('Épée');
    const c = combat(actor('Hero', { surprised: true, items: [sword] }));
    await start(c);
    await start(c);
    expect(created).toHaveBeenCalledTimes(1);
    isGM = false;
    const d = combat(actor('Hero', { surprised: true, items: [sword] }));
    await start(d);
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('textes en et fr, fonction au registre', () => {
    expect(features.surprisedWeapons).toBe(feature);
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of [
        'settings.surprisedWeapons.name',
        'settings.surprisedWeapons.hint',
        'settings.surprisedWeapons.choices.unequip',
        'settings.surprisedWeapons.choices.remind',
        'settings.surprisedWeapons.choices.none',
        'surprisedWeapons.title',
        'surprisedWeapons.stowed',
        'surprisedWeapons.remind',
      ]) {
        expect(lang[`${ID}.${key}`]).toBeTruthy();
      }
    }
  });
});
