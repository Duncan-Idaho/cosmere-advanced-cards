import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOCUMENT_ID, syncAction, type StandUpActor } from '../src/features/stand-up/action';
import { onPreUse, type ProneActor } from '../src/features/stand-up/use';
import action from '../packs-src/actions/stand-up.json';

let created: unknown[];
let warnings: string[];
let api: Record<string, unknown> | undefined;
let combat: object | null;

beforeEach(() => {
  created = [];
  warnings = [];
  api = undefined;
  combat = null;
  vi.stubGlobal('game', {
    i18n: { localize: (key: string) => key, format: (key: string) => key },
    packs: {
      get: () => ({
        getDocuments: async () => [{ system: action.system, toObject: () => ({ ...action }) }],
      }),
    },
    modules: { get: () => (api ? { active: true, api } : undefined) },
    get combat() {
      return combat;
    },
    combats: [],
    users: {
      filter: (test: (user: object) => boolean) => [{ id: 'gm' }, { id: 'autre' }].filter(test),
    },
  });
  vi.stubGlobal('ui', { notifications: { warn: (text: string) => warnings.push(text) } });
  vi.stubGlobal('foundry', { utils: { escapeHTML: (text: string) => text } });
  vi.stubGlobal('ChatMessage', { create: async (data: unknown) => created.push(data) });
});

afterEach(() => vi.unstubAllGlobals());

function character(statuses: string[] = ['prone'], type = 'character') {
  const items: { id: string; system: { id?: string } }[] = [];
  const actor = {
    uuid: `Actor.${Math.random()}`,
    name: 'Kal',
    type,
    isOwner: true,
    statuses: new Set(statuses),
    items,
    createEmbeddedDocuments: vi.fn(
      async (_: string, data: { _id: string; system: { id?: string } }[]) => {
        for (const { _id, system } of data) items.push({ id: _id, system });
      },
    ),
    deleteEmbeddedDocuments: vi.fn(async (_: string, ids: string[]) => {
      for (const id of ids)
        items.splice(
          items.findIndex((item) => item.id === id),
          1,
        );
    }),
    toggleStatusEffect: vi.fn(async (status: string) => actor.statuses.delete(status)),
    testUserPermission: (user: { id: string }) => user.id === 'gm',
  };
  return actor;
}

const sync = (actor: ReturnType<typeof character>, enabled = true) =>
  syncAction(actor as unknown as StandUpActor, enabled);

describe('l’action suit Prone', () => {
  it('est ajoutée avec le même identifiant à chaque chute, une seule fois, puis retirée', async () => {
    const actor = character();
    for (let fall = 0; fall < 2; fall++) {
      actor.statuses.add('prone');
      await Promise.all([sync(actor), sync(actor)]);
      expect(actor.items.map(({ id }) => id)).toEqual([DOCUMENT_ID]);
      expect(actor.createEmbeddedDocuments).toHaveBeenLastCalledWith('Item', expect.any(Array), {
        keepId: true,
      });
      actor.statuses.delete('prone');
      await sync(actor);
      expect(actor.items).toEqual([]);
    }
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(2);
  });

  it('ne concerne ni un adversaire, ni le réglage coupé', async () => {
    const adversary = character(['prone'], 'adversary');
    await sync(adversary);
    const actor = character();
    await sync(actor);
    await sync(actor, false);
    expect(adversary.items).toEqual([]);
    expect(actor.items).toEqual([]);
  });

  it('a un identifiant de document que Foundry accepte', () => {
    expect(DOCUMENT_ID).toMatch(/^[a-zA-Z0-9]{16}$/);
    expect(action._id).toBe(DOCUMENT_ID);
  });
});

/** Utilise l'action et attend la fin de son effet. */
async function use(actor: ReturnType<typeof character>) {
  const result = onPreUse(
    { system: { id: 'cac-stand-up' }, actor: actor as unknown as ProneActor },
    {},
  );
  await new Promise((done) => setTimeout(done));
  return result;
}

function fork({ can, speed }: { can: boolean; speed: number }) {
  const combatant = {};
  combat = { started: true, getCombatantsByActor: () => [combatant] };
  api = {
    canStandUp: () => can,
    standUp: vi.fn(async () => true),
    getSpeed: () => speed,
  };
  return api.standUp as ReturnType<typeof vi.fn>;
}

describe('utiliser l’action', () => {
  it('arrête l’usage normal, et laisse les autres objets', async () => {
    expect(await use(character())).toBe(false);
    expect(onPreUse({ system: { id: 'strike' } }, {})).toBe(true);
  });

  it('sans le fork : retire Prone et le rappelle aux propriétaires', async () => {
    const actor = character();
    await use(actor);
    expect(actor.statuses.has('prone')).toBe(false);
    expect(created).toEqual([expect.objectContaining({ whisper: ['gm'] })]);
  });

  it('en combat avec le fork : son effet seul', async () => {
    const standUp = fork({ can: true, speed: 13 });
    const actor = character();
    await use(actor);
    expect(standUp).toHaveBeenCalledTimes(1);
    expect(actor.toggleStatusEffect).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });

  it('refusé par un état : un avertissement, rien ne change', async () => {
    const standUp = fork({ can: false, speed: 0 });
    const actor = character(['prone', 'restrained']);
    await use(actor);
    expect(warnings).toEqual(['cosmere-advanced-cards.standUp.forbidden']);
    expect(standUp).not.toHaveBeenCalled();
    expect(actor.statuses.has('prone')).toBe(true);
    expect(created).toEqual([]);
  });

  it('règle du fork coupée : retrait et rappel, même sous Restrained', async () => {
    fork({ can: false, speed: 25 });
    const actor = character(['prone', 'restrained']);
    await use(actor);
    expect(actor.statuses.has('prone')).toBe(false);
    expect(created).toHaveLength(1);
  });

  it('debout : rien', async () => {
    const actor = character([]);
    await use(actor);
    expect(actor.toggleStatusEffect).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });
});
