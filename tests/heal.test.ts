// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import item from '../packs-src/actions/treat-medicine.json';
import { wrapCardRendering } from '../src/card-rendering';
import * as heal from '../src/features/heal';
import { FIELD_MEDICINE_ID, TREAT_ID, type SystemActor } from '../src/features/heal/system';
import {
  checkMedicineRank,
  grantWithBasicActions,
  localizeAction,
  penalizeSelfTreatment,
  resuscitationCost,
} from '../src/features/heal/use';
import { resuscitationDifficulty } from '../src/features/heal/rules';
import type { Mode } from '../src/roll-sources/rules';

const MODULE = 'cosmere-advanced-cards';

class ActorStub {
  isOwner = true;
  statuses = new Set<string>();
  actions: { system: { id: string } }[] = [];
  items: { type: string; system: { id: string } }[] = [];
  applyDamage = vi.fn(async () => {});
  createEmbeddedDocuments = vi.fn(async () => {});
  system: SystemActor['system'];
  constructor(
    public name: string,
    rank: number,
    die?: string,
  ) {
    this.system = { skills: { med: { rank } }, ...(die && { recovery: { die: { value: die } } }) };
  }
  get uuid() {
    return `Actor.${this.name}`;
  }
}

let values: Record<string, unknown>;
let selected: { actor: ActorStub }[];
let targets: Set<{ actor: ActorStub }>;
let warn: ReturnType<typeof vi.fn>;
let rolled: { formula: string; toMessage: ReturnType<typeof vi.fn> }[];
let healer: ActorStub;
let ally: ActorStub;
const packDocument = { system: { id: TREAT_ID }, toObject: () => ({ name: 'Treat (Medicine)' }) };

const translate = (key: string, data: Record<string, string> = {}) =>
  Object.entries(data).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, value),
    (en as Record<string, string>)[key]!,
  );

beforeEach(() => {
  values = { 'cosmere-rpg.applyButtonsTo': 0, 'cosmere-rpg.enableApplyButtons': true };
  selected = [];
  targets = new Set();
  warn = vi.fn();
  healer = new ActorStub('Soigneur', 2);
  ally = new ActorStub('Allié', 0, 'd6');
  vi.stubGlobal('Actor', ActorStub);
  vi.stubGlobal('ChatMessage', { getSpeaker: () => ({}) });
  rolled = [];
  // Le dé donne toujours 4 ; les termes constants de la formule s'ajoutent.
  vi.stubGlobal(
    'Roll',
    class {
      total: number;
      toMessage = vi.fn(async () => {});
      constructor(public formula: string) {
        this.total = formula
          .split(' + ')
          .reduce((sum, term) => sum + (term.includes('d') ? 4 : Number(term)), 0);
        rolled.push(this);
      }
      async evaluate() {
        return this;
      }
    },
  );
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn, info: vi.fn() } });
  vi.stubGlobal('canvas', {
    tokens: {
      get controlled() {
        return selected;
      },
    },
  });
  vi.stubGlobal('game', {
    user: { id: 'moi', isGM: false, targets },
    i18n: { localize: translate, format: translate },
    packs: new Map([[`${MODULE}.actions`, { getDocuments: async () => [packDocument] }]]),
    settings: {
      register: (scope: string, key: string, data: { default: unknown }) =>
        (values[`${scope}.${key}`] ??= data.default),
      get: (scope: string, key: string) => values[`${scope}.${key}`],
    },
  });
  heal.register();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

interface Card {
  id?: string;
  total?: number;
  self?: boolean;
  dc?: number;
}

function message({ id = TREAT_ID, total = 15, self = false, dc }: Card = {}) {
  const flags: Record<string, unknown> = {};
  return {
    id: 'message',
    isAuthor: true,
    actorSource: healer,
    itemSource: { type: 'action', system: { id } },
    rolls: [
      {
        total,
        options: { ...(self && { cacSelf: true }), ...(dc && { cacResuscitation: { dc } }) },
      },
    ],
    getFlag: (_scope: string, key: string) => flags[key],
    setFlag: async (_scope: string, key: string, value: unknown) => (flags[key] = value),
  };
}

async function render(card = message()): Promise<HTMLElement> {
  const Message = class {
    async renderHTML() {
      const html = document.createElement('li');
      html.innerHTML = '<div class="chat-card"><section class="chat-card-tray"></section></div>';
      return html;
    }
  };
  Object.assign(Message.prototype, card);
  wrapCardRendering(Message, { heal });
  return new Message().renderHTML();
}

/** Clique le bouton et attend la fin des promesses du soin. */
async function click(html: HTMLElement) {
  html.querySelector<HTMLButtonElement>('button.cac-heal')!.click();
  await new Promise((resolve) => setTimeout(resolve));
}

describe('bouton de soin', () => {
  it('Soigner réussi : le jeton sélectionné regagne les rangs en Médecine', async () => {
    const html = await render();
    expect(html.querySelector('button.cac-heal')!.textContent).toContain('Heal 2 health');
    expect(html.querySelector('.cac-heal + .chat-card-tray')).not.toBeNull();
    selected = [{ actor: ally }];
    await click(html);
    expect(ally.applyDamage).toHaveBeenCalledExactlyOnceWith(
      [{ amount: 2, type: 'heal' }],
      expect.anything(),
    );
  });

  it('suit applyButtonsTo : jetons ciblés', async () => {
    values['cosmere-rpg.applyButtonsTo'] = 1;
    targets.add({ actor: ally });
    await click(await render());
    expect(ally.applyDamage).toHaveBeenCalledOnce();
  });

  // Cosmere 3.2.0 range le réglage en texte une fois la fenêtre des réglages enregistrée.
  it.each([
    [0, ['selected']],
    [1, ['targeted']],
    [2, ['selected', 'targeted']],
    [3, ['selected']],
    [4, ['targeted']],
    ['abc', ['selected']],
  ])('réglage %s, en nombre comme en texte', async (mode, expected) => {
    for (const value of [mode, String(mode)]) {
      const actors = {
        selected: new ActorStub('Sélectionné', 0, 'd6'),
        targeted: new ActorStub('Ciblé', 0, 'd6'),
      };
      values['cosmere-rpg.applyButtonsTo'] = value;
      selected = [{ actor: actors.selected }];
      targets.clear();
      targets.add({ actor: actors.targeted });
      await click(await render());
      const healed = Object.entries(actors)
        .filter(([, actor]) => actor.applyDamage.mock.calls.length)
        .map(([name]) => name);
      expect(healed).toEqual(expected);
    }
  });

  it('sans jeton, avertit sans rien soigner', async () => {
    await click(await render());
    expect(warn).toHaveBeenCalledOnce();
  });

  it('autre action : pas de bouton', async () => {
    expect((await render(message({ id: 'strike' }))).querySelector('button')).toBeNull();
  });

  it('Soigner raté : bouton grisé avec « Échec », actif, qui soigne comme une réussite', async () => {
    const html = await render(message({ total: 14 }));
    const button = html.querySelector<HTMLButtonElement>('button.cac-heal')!;
    expect(button.textContent).toContain('Heal 2 health (Failure)');
    expect(button.classList).toContain('cac-failed');
    expect(button.disabled).toBe(false);
    selected = [{ actor: ally }];
    await click(html);
    expect(ally.applyDamage).toHaveBeenCalledExactlyOnceWith(
      [{ amount: 2, type: 'heal' }],
      expect.anything(),
    );
  });

  it('Soigner réussi : bouton non grisé', async () => {
    const button = (await render()).querySelector('button.cac-heal')!;
    expect(button.classList).not.toContain('cac-failed');
    expect(button.textContent).not.toContain('Failure');
  });

  it('textes français et anglais de l’échec', () => {
    const key = `${MODULE}.heal.button.treatFailure`;
    expect((fr as Record<string, string>)[key]).toBe('Soigner : {rank} PV (Échec)');
    expect((en as Record<string, string>)[key]).toBe('Heal {rank} health (Failure)');
  });

  it('pas de bouton si le système les désactive ou si la fonction l’est', async () => {
    values['cosmere-rpg.enableApplyButtons'] = false;
    expect((await render()).querySelector('button')).toBeNull();
    values['cosmere-rpg.enableApplyButtons'] = true;
    values[`${MODULE}.healActions`] = false;
    expect((await render()).querySelector('button')).toBeNull();
  });

  it.each([
    ['inconscient', () => ally.statuses.add('unconscious')],
    ['non possédé', () => (ally.isOwner = false)],
  ])('cible %s : refusée', async (_name, arrange) => {
    arrange();
    selected = [{ actor: ally }];
    await click(await render());
    expect(ally.applyDamage).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('se soigner demande un test avec désavantage', async () => {
    selected = [{ actor: healer }];
    await click(await render());
    expect(healer.applyDamage).not.toHaveBeenCalled();
    await click(await render(message({ self: true })));
    expect(healer.applyDamage).toHaveBeenCalledOnce();
  });

  it.each([
    [15, 'd6 + 2', 6],
    [14, 'd6', 4],
  ])(
    'Field Medicine à %i : un jet %s, %i PV, repris au second clic',
    async (total, formula, amount) => {
      const card = message({ id: FIELD_MEDICINE_ID, total });
      const html = await render(card);
      selected = [{ actor: ally }];
      await click(html);
      await click(html);
      expect(rolled.map((roll) => roll.formula)).toEqual([formula]);
      expect(rolled[0]!.toMessage).toHaveBeenCalledOnce();
      expect(ally.applyDamage.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
        [{ amount, type: 'heal' }],
        [{ amount, type: 'heal' }],
      ]);
    },
  );

  it.each([
    [15, 2],
    [14, 0],
  ])('Field Medicine à %i sans dé de récupération : %i PV, sans jet', async (total, amount) => {
    ally = new ActorStub('Adversaire', 0);
    selected = [{ actor: ally }];
    await click(await render(message({ id: FIELD_MEDICINE_ID, total })));
    expect(rolled).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    expect(ally.applyDamage).toHaveBeenCalledTimes(amount ? 1 : 0);
  });
});

describe('utilisation de l’action', () => {
  const action = (owner = healer) => ({ type: 'action', system: { id: TREAT_ID }, actor: owner });

  it('demande 1 rang en Médecine', () => {
    expect(checkMedicineRank(action() as never, {})).toBe(true);
    expect(checkMedicineRank(action(ally) as never, {})).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });

  function d20(mode?: Mode) {
    return {
      terms: [{ number: 1, modifiers: [] as string[] }],
      options: { advantageMode: mode } as { advantageMode?: Mode; cacSelf?: boolean },
      evaluate: () => 'évalué',
      resetFormula: vi.fn(),
    };
  }

  it('désavantage sur soi, même après le dialogue de jet', () => {
    targets.add({ actor: healer });
    const roll = d20();
    penalizeSelfTreatment(roll, action() as never);
    roll.options.advantageMode = 'none';
    expect(roll.evaluate()).toBe('évalué');
    expect(roll.terms[0]).toEqual({ number: 2, modifiers: ['kl'] });
    expect(roll.options).toEqual({ advantageMode: 'disadvantage', cacSelf: true });
  });

  it('rien sur un allié', () => {
    targets.add({ actor: ally });
    const roll = d20();
    penalizeSelfTreatment(roll, action() as never);
    roll.evaluate();
    expect(roll.terms[0]).toEqual({ number: 1, modifiers: [] });
    expect(roll.options.cacSelf).toBeUndefined();
  });
});

describe('fiche d’acteur', () => {
  function sheet(owner: ActorStub) {
    owner.actions = [{ system: { id: TREAT_ID }, uuid: 'Actor.a.Item.soin' } as never];
    const element = document.createElement('div');
    element.innerHTML = `<ul><li data-item-uuid="Actor.a.Item.soin"></li>
      <li data-item-uuid="Actor.a.Item.autre"></li></ul>`;
    // Le hook tel que la fonction l'a inscrit.
    const [, onRender] = vi
      .mocked(Hooks.on)
      .mock.calls.find(([name]) => String(name) === 'renderApplicationV2')!;
    (onRender as unknown as (app: object) => void)({ actor: owner, element });
    return [...element.querySelectorAll<HTMLElement>('li')].map((li) => li.dataset.itemUuid);
  }

  it('sans rang en Médecine, l’action n’est pas proposée', () => {
    expect(sheet(ally)).toEqual(['Actor.a.Item.autre']);
  });

  it('avec un rang, elle reste', () => {
    expect(sheet(healer)).toHaveLength(2);
  });

  it('fonction désactivée, elle reste', () => {
    values[`${MODULE}.healActions`] = false;
    expect(sheet(ally)).toHaveLength(2);
  });
});

describe('arrivée sur un acteur', () => {
  const pack = (parent: unknown) => ({ system: { id: 'basic-actions-pack' }, parent });

  it('accompagne le Basic Actions Pack, une fois, chez qui l’ajoute', async () => {
    await grantWithBasicActions(pack(healer) as never, 'autre');
    expect(healer.createEmbeddedDocuments).not.toHaveBeenCalled();
    await grantWithBasicActions(pack(healer) as never, 'moi');
    expect(healer.createEmbeddedDocuments).toHaveBeenCalledExactlyOnceWith('Item', [
      { name: 'Treat (Medicine)' },
    ]);
    healer.actions = [{ system: { id: TREAT_ID } }];
    await grantWithBasicActions(pack(healer) as never, 'moi');
    expect(healer.createEmbeddedDocuments).toHaveBeenCalledOnce();
  });

  it('prend la langue de qui l’ajoute, sauf action renommée', () => {
    (game.i18n as { localize: (key: string) => string }).localize = (key) =>
      (fr as Record<string, string>)[key]!;
    const updateSource = vi.fn();
    const added = { system: { id: TREAT_ID }, parent: healer, updateSource };
    localizeAction({ ...added, name: item.name } as never);
    expect(updateSource).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: 'Soigner (Médecine)' }),
    );
    localizeAction({ ...added, name: 'Premiers soins' } as never);
    expect(updateSource).toHaveBeenCalledOnce();
  });
});

describe('action du compendium', () => {
  it('reprend les textes anglais', () => {
    expect(item.name).toBe(en[`${MODULE}.heal.action.name`]);
    expect(item.system.description.value).toBe(en[`${MODULE}.heal.action.description`]);
  });

  it('coûte 2 focus et teste la Médecine, sans formule de dégâts', () => {
    expect(item.system.activation.consumption[0]).toMatchObject({
      resource: 'foc',
      value: { min: 2, max: 2 },
    });
    expect(item.system.skillTest.skill).toBe('med');
    expect(item.system.damage.formula).toBeNull();
  });
});

describe('Resuscitation', () => {
  const field = {
    type: 'action',
    system: { id: FIELD_MEDICINE_ID },
    get actor() {
      return healer;
    },
  };
  const talent = { type: 'talent', system: { id: 'resuscitation' } };
  const entry = (min: number) => ({
    type: 'resource',
    resource: 'foc',
    value: { min, max: min },
    clone: ({ value }: { value: { min: number; max: number } }) => ({ ...entry(value.min) }),
  });
  const cost = (item = field) =>
    resuscitationCost(item as never, healer as never, [entry(1)] as never, []);

  beforeEach(() => {
    ally.statuses.add('unconscious');
    (ally.system as { injuries?: { value: number } }).injuries = { value: 3 };
  });

  it('le DD monte de 5 par blessure au-delà de la première', () => {
    expect([0, 1, 2, 3].map(resuscitationDifficulty)).toEqual([15, 15, 20, 25]);
  });

  it('coût de 3 focus et DD sur le jet, avec le talent et une cible inconsciente', () => {
    healer.items.push(talent);
    targets.add({ actor: ally });
    expect(cost()!.consumption[0]!.value).toEqual({ min: 3, max: 3 });
    expect(cost()!.preset).toEqual({ index: 0, amount: 3 });
    const roll = {
      terms: [{ number: 1, modifiers: [] }],
      options: {} as Record<string, unknown>,
      evaluate: vi.fn(),
    };
    penalizeSelfTreatment(roll as never, field as never);
    expect(roll.options.cacResuscitation).toEqual({ dc: 25 });
  });

  it('vaut aussi sur une cible morte, et le jet le retient', () => {
    healer.items.push(talent);
    ally.statuses.clear();
    ally.statuses.add('dead');
    targets.add({ actor: ally });
    expect(cost()!.preset).toEqual({ index: 0, amount: 3 });
    const roll = {
      terms: [{ number: 1, modifiers: [] }],
      options: {} as Record<string, unknown>,
      evaluate: vi.fn(),
    };
    penalizeSelfTreatment(roll as never, field as never);
    expect(roll.options.cacResuscitation).toEqual({ dc: 25, dead: true });
  });

  it.each([
    ['sans le talent', () => healer.items.splice(0)],
    ['cible consciente', () => ally.statuses.delete('unconscious')],
  ])('%s : rien ne change', (_name, arrange) => {
    healer.items.push(talent);
    targets.add({ actor: ally });
    arrange();
    expect(cost()).toBeNull();
    const roll = { terms: [], options: {} as Record<string, unknown>, evaluate: vi.fn() };
    penalizeSelfTreatment(roll as never, field as never);
    expect(roll.options.cacResuscitation).toBeUndefined();
  });

  it('« Soigner » ne change pas', () => {
    healer.items.push(talent);
    targets.add({ actor: ally });
    expect(cost({ ...field, system: { id: TREAT_ID } })).toBeNull();
  });

  it('réussite au DD : le bouton soigne la cible inconsciente', async () => {
    selected = [{ actor: ally }];
    const html = await render(message({ id: FIELD_MEDICINE_ID, total: 25, dc: 25 }));
    expect(html.querySelector('button.cac-heal')!.textContent).toContain(
      'Revive: recovery die + 2',
    );
    await click(html);
    expect(ally.applyDamage).toHaveBeenCalledExactlyOnceWith(
      [{ amount: 6, type: 'heal' }],
      expect.anything(),
    );
  });

  it('échec au DD (24 sur 25) : aucune santé, pas de jet', async () => {
    selected = [{ actor: ally }];
    const html = await render(message({ id: FIELD_MEDICINE_ID, total: 24, dc: 25 }));
    expect(html.querySelector('button.cac-heal')!.classList).toContain('cac-failed');
    await click(html);
    expect(ally.applyDamage).not.toHaveBeenCalled();
    expect(rolled).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('sans Resuscitation, Field Medicine refuse toujours une cible inconsciente', async () => {
    selected = [{ actor: ally }];
    await click(await render(message({ id: FIELD_MEDICINE_ID, total: 25 })));
    expect(ally.applyDamage).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });
});
