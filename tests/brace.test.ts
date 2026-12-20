// Brace (#99) : l'état Braced posé à l'usage de l'action, le désavantage contre la cible, et ce qui y met fin.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import {
  braceSources,
  onDeleteCombat,
  onUpdateToken,
  onUseItem,
  type BraceActor,
  type BraceItem,
} from '../src/features/conditions/brace';
import type { RollContext } from '../src/roll-sources';

let targets: unknown[];
let created: { create: ReturnType<typeof vi.fn> };
let isGm: boolean;

const effect = (id: string, braced: boolean) => ({
  id,
  statuses: new Set<string>(),
  flags: { 'cosmere-advanced-cards': { braced } },
});

function actor(statuses: string[] = [], effects: ReturnType<typeof effect>[] = []) {
  return {
    uuid: 'Actor.a',
    name: 'Kal',
    statuses: new Set(statuses),
    effects,
    createEmbeddedDocuments: vi.fn(async () => []),
    deleteEmbeddedDocuments: vi.fn(async () => []),
  };
}

const brace = (who: BraceActor): BraceItem => ({
  type: 'action',
  uuid: 'Item.b',
  actor: who,
  system: { id: 'brace' },
});
const attackContext = { isAttack: true } as RollContext;
const target = (...statuses: string[]) => ({ actor: { statuses: new Set(statuses) } });

beforeEach(() => {
  targets = [];
  isGm = true;
  created = { create: vi.fn(async () => ({})) };
  const lookup = (key: string) => (en as Record<string, string>)[key] ?? key;
  vi.stubGlobal('ChatMessage', created);
  vi.stubGlobal('foundry', { utils: { randomID: () => 'abc' } });
  vi.stubGlobal('game', {
    i18n: { localize: lookup, format: lookup },
    user: {
      id: 'u1',
      get targets() {
        return targets;
      },
    },
    users: {
      get activeGM() {
        return { isSelf: isGm };
      },
    },
  });
});

describe('désavantage contre une cible Braced', () => {
  it('préremplit le désavantage quand toutes les cibles sont à couvert', () => {
    targets = [target('braced')];
    expect(braceSources(attackContext)).toMatchObject([{ mode: 'disadvantage', name: 'Braced' }]);
  });
  it('dit seulement quand certaines cibles le sont, sans désavantage fixé à tort', () => {
    targets = [target('braced'), target()];
    expect(braceSources(attackContext)[0]!.message).toMatch(/brace\.some/);
  });
  it('rien sans cible Braced, hors attaque, ou pour un soin', () => {
    targets = [target('prone')];
    expect(braceSources(attackContext)).toEqual([]);
    targets = [target('braced')];
    expect(braceSources({ isAttack: false } as RollContext)).toEqual([]);
    expect(
      braceSources({
        isAttack: true,
        item: { system: { damage: { type: 'heal' } } },
      } as RollContext),
    ).toEqual([]);
  });
  it('ignore un jeton caché', () => {
    targets = [{ ...target('braced'), document: { hidden: true } }];
    expect(braceSources(attackContext)).toEqual([]);
  });
});

describe('usage de Brace', () => {
  it('pose l’effet Braced et rappelle le couvert', async () => {
    const who = actor();
    await onUseItem(brace(who));
    const [type, data] = who.createEmbeddedDocuments.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>[],
    ];
    expect(type).toBe('ActiveEffect');
    expect(data[0]).toMatchObject({ statuses: ['braced'], name: 'Braced' });
    expect(String(data[0]!.img)).toContain('assets/braced.svg');
    expect(created.create.mock.calls[0]![0].content).toContain('cover within 5 feet');
  });
  it('mentionne Prone sans couvert', async () => {
    await onUseItem(brace(actor(['prone'])));
    expect(created.create.mock.calls[0]![0].content).toContain('(Prone)');
  });
  it('ne double pas l’effet', async () => {
    const who = actor(['braced']);
    await onUseItem(brace(who));
    expect(who.createEmbeddedDocuments).not.toHaveBeenCalled();
  });
});

describe('fin de Brace', () => {
  it('une attaque retire l’effet, pas un autre usage', async () => {
    const who = actor(['braced'], [effect('e1', true), effect('e2', false)]);
    await onUseItem({ type: 'action', actor: who, system: { id: 'dodge' } });
    expect(who.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    await onUseItem({ type: 'weapon', actor: who, system: {} });
    expect(who.deleteEmbeddedDocuments).toHaveBeenCalledWith('ActiveEffect', ['e1']);
  });
  it('un déplacement du jeton, par son auteur seulement', () => {
    const who = actor(['braced'], [effect('e1', true)]);
    onUpdateToken({ actor: who }, { name: 'x' }, 'u1');
    onUpdateToken({ actor: who }, { x: 10 }, 'autre');
    expect(who.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    onUpdateToken({ actor: who }, { x: 10 }, 'u1');
    expect(who.deleteEmbeddedDocuments).toHaveBeenCalledOnce();
  });
  it('la fin du combat, par le MJ actif', () => {
    const who = actor(['braced'], [effect('e1', true)]);
    isGm = false;
    onDeleteCombat({ combatants: [{ actor: who }] });
    expect(who.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    isGm = true;
    onDeleteCombat({ combatants: [{ actor: who }, { actor: who }] });
    expect(who.deleteEmbeddedDocuments).toHaveBeenCalledOnce();
  });
});

describe('textes', () => {
  it('même clés en anglais et en français', () => {
    const keys = (json: object) => Object.keys(json).filter((key) => key.includes('.brace.'));
    expect(keys(fr).sort()).toEqual(keys(en).sort());
    expect(keys(en)).not.toHaveLength(0);
  });
});
