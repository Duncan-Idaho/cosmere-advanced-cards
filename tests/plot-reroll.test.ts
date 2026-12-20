// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import * as plotReroll from '../src/features/plot-reroll';

const SETTING = 'cosmere-advanced-cards.plotReroll';

interface Result {
  result: number;
  active: boolean;
  success?: boolean;
  failure?: boolean;
  count?: number;
  discarded?: boolean;
  rerolled?: boolean;
}

/** Les faces que les prochains dés d'intrigue tirent. */
let faces: number[];
/** Ce que fait la fenêtre de choix du système sur un dé à deux faces (`pick-dice-result.ts`). */
let pick: (results: Result[]) => void;

function resolve(face: number): Result {
  const result: Result = { result: face, active: true, count: face <= 2 ? face * 2 : 0 };
  if (face <= 2) result.failure = true;
  if (face >= 5) result.success = true;
  return result;
}

class PlotDie {
  isPlotDie = true;
  number: number;
  modifiers: string[];
  options: object;
  results: Result[];

  constructor(data: {
    number?: number;
    modifiers?: string[];
    options?: object;
    results?: Result[];
  }) {
    this.number = data.number ?? 1;
    this.modifiers = data.modifiers ?? [];
    this.options = data.options ?? {};
    this.results = data.results ?? [];
  }

  async evaluate() {
    for (let i = 0; i < this.number; i++) this.results.push(resolve(faces.shift()!));
    if (this.modifiers.includes('p')) pick(this.results);
    return this;
  }

  get total() {
    return this.results.reduce((sum, r) => sum + (r.active ? (r.count ?? r.result) : 0), 0);
  }
}

interface TermData {
  plot?: boolean;
  value?: number;
  number?: number;
  modifiers?: string[];
  results?: Result[];
}

/** Un jet réduit à ses termes : des nombres et des dés d'intrigue. */
class FakeRoll {
  terms: (PlotDie | { total: number })[];
  _total: number;

  constructor(data: { terms: TermData[] }) {
    this.terms = data.terms.map((t) => (t.plot ? new PlotDie(t) : { total: t.value! }));
    this._total = this._evaluateTotal();
  }

  static fromData(data: { terms: TermData[] }) {
    return new FakeRoll(data);
  }

  static fromTerms(terms: PlotDie[]) {
    const roll = new FakeRoll({ terms: [] });
    roll.terms = terms;
    roll._total = roll._evaluateTotal();
    return roll;
  }

  _evaluateTotal() {
    return this.terms.reduce((sum, t) => sum + t.total, 0);
  }

  get total() {
    return this._total;
  }

  toJSON() {
    return {
      terms: this.terms.map((t) =>
        t instanceof PlotDie
          ? { plot: true, number: t.number, modifiers: t.modifiers, results: t.results }
          : { value: t.total },
      ),
    };
  }
}

const d20 = (value = 12) => ({ value });
const plot = (face: number, extra: TermData = {}): TermData => ({
  plot: true,
  results: [resolve(face)],
  ...extra,
});
const roll = (...terms: TermData[]) => new FakeRoll({ terms });

let values: Map<string, unknown>;
let registered: Map<string, Record<string, unknown>>;
let isGM: boolean;
let hook: ReturnType<typeof vi.fn>;
let showForRoll: ReturnType<typeof vi.fn>;

beforeEach(() => {
  registered = new Map();
  values = new Map();
  faces = [];
  pick = () => {};
  isGM = false;
  hook = vi.fn(() => true);
  showForRoll = vi.fn(async () => true);
  vi.stubGlobal('game', {
    i18n: { localize: (key: string) => key },
    get user() {
      return { isGM };
    },
    settings: {
      register: (namespace: string, key: string, data: Record<string, unknown>) =>
        registered.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(`${namespace}.${key}`) ?? registered.get(`${namespace}.${key}`)!.default,
    },
  });
  vi.stubGlobal('Hooks', { call: hook });
  vi.stubGlobal('Roll', FakeRoll);
  vi.stubGlobal('foundry', { utils: { deepClone: structuredClone } });
  plotReroll.register();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

interface MessageOptions {
  rolls?: FakeRoll[];
  author?: boolean;
  visible?: boolean;
  whisper?: string[];
  blind?: boolean;
}

function message({
  rolls = [],
  author = true,
  visible = true,
  whisper = [],
  blind = false,
}: MessageOptions = {}) {
  return {
    rolls,
    isAuthor: author,
    isContentVisible: visible,
    whisper,
    blind,
    update: vi.fn<(changes: { rolls: FakeRoll[] }) => Promise<void>>(async () => {}),
  };
}

const card = () => {
  const element = document.createElement('li');
  element.innerHTML =
    '<div class="message-content"><div class="chat-card">' +
    '<section class="chat-card-section skill"><div class="dice-roll">' +
    '<h4 class="dice-total">12</h4><h4 class="dice-total ignored">7</h4>' +
    '</div></section>' +
    '</div></div>';
  return element;
};

function render(subject: ReturnType<typeof message>, html = card()): HTMLElement {
  plotReroll.onRenderCard(subject as unknown as ChatMessage, html);
  return html;
}

const button = (html: HTMLElement) =>
  html.querySelector<HTMLButtonElement>('[data-cac-reroll-plot]');

/** Clique le bouton et laisse la relance se terminer ; rend les jets écrits dans le message. */
async function reroll(subject: ReturnType<typeof message>): Promise<FakeRoll[]> {
  button(render(subject))!.click();
  await new Promise((done) => setTimeout(done, 0));
  return subject.update.mock.calls[0]![0].rolls;
}

const die = (subject: FakeRoll) => subject.terms.find((t) => t instanceof PlotDie) as PlotDie;

describe('réglage', () => {
  it('est au registre des fonctions, avant les boutons de focus', () => {
    const order = Object.keys(features);
    expect(features.plotReroll).toBe(plotReroll);
    expect(order.indexOf('plotReroll')).toBeLessThan(order.indexOf('focusButtons'));
  });

  it('déclare un réglage du monde, activé par défaut, avec ses textes', () => {
    const setting = registered.get(SETTING)!;
    expect(setting).toMatchObject({ scope: 'world', config: true, type: Boolean, default: true });
    expect(plotReroll.isActive()).toBe(true);
    values.set(SETTING, false);
    expect(plotReroll.isActive()).toBe(false);

    const tooltip = button(render(message({ rolls: [roll(plot(3))] })))!.dataset.tooltip!;
    const keys = [
      setting.name as string,
      setting.hint as string,
      tooltip,
      'cosmere-advanced-cards.plotReroll.label',
    ];
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of keys) expect(lang[key], key).toBeTruthy();
    }
  });
});

describe('bouton', () => {
  beforeEach(() => {
    vi.stubGlobal('game', {
      user: { isGM: false },
      i18n: { localize: (key: string) => key },
      settings: { get: () => true },
    });
  });

  it('est dans l’encart du total retenu d’une carte qui a un dé d’intrigue', () => {
    const html = render(message({ rolls: [roll(d20(), plot(3))] }));
    const total = button(html)!.parentElement!;
    expect(total.matches('.chat-card-section.skill .dice-total.cac-has-reroll')).toBe(true);
    expect(total.matches('.ignored')).toBe(false);
    expect(html.querySelectorAll('[data-cac-reroll-plot]')).toHaveLength(1);
    expect(button(html)!.ariaLabel).toBe('cosmere-advanced-cards.plotReroll.label');
  });

  it('est dans l’encart d’un dé d’intrigue lancé seul', () => {
    const html = document.createElement('li');
    html.innerHTML =
      '<div class="message-content"><div class="dice-roll"><h4 class="dice-total">0</h4></div></div>';
    render(message({ rolls: [roll(plot(6))] }), html);
    expect(button(html)!.parentElement!.matches('.dice-total')).toBe(true);
  });

  it.each([
    ['sans dé d’intrigue', { rolls: [roll(d20())] }],
    ['sans jet', {}],
    ['contenu caché', { rolls: [roll(plot(3))], visible: false }],
    ['ni auteur ni MJ', { rolls: [roll(plot(3))], author: false }],
  ])('est absent : %s', (_name, options) => {
    expect(button(render(message(options)))).toBeNull();
  });
});

describe('relance', () => {
  it('le MJ voit le bouton sur la carte d’un autre', async () => {
    isGM = true;
    faces = [6];
    const [next] = await reroll(message({ rolls: [roll(d20(), plot(3))], author: false }));
    expect(die(next!).results[0]!.result).toBe(6);
  });

  it('change le seul dé d’intrigue : complication puis opportunité, total recalculé', async () => {
    const attack = roll(d20(9));
    const test = roll(d20(12), plot(2));
    expect(test.total).toBe(16);
    faces = [5];
    const rolls = await reroll(message({ rolls: [test, attack] }));

    expect(rolls[1]).toBe(attack);
    expect(rolls[0]!.total).toBe(12);
    expect(rolls[0]!.terms[0]).toEqual({ total: 12 });
    // Le système compte `results[0]` : le nouveau résultat est en tête, l'ancien marqué relancé.
    expect(die(rolls[0]!).results).toEqual([
      { result: 5, active: true, count: 0, success: true },
      { result: 2, active: false, count: 4, failure: true, rerolled: true, discarded: true },
    ]);
    // Le message n'est changé que par `update`.
    expect(test.total).toBe(16);
    expect(die(test).results).toHaveLength(1);
  });

  it('ajoute le bonus d’une nouvelle complication', async () => {
    faces = [1];
    const [next] = await reroll(message({ rolls: [roll(d20(12), plot(3))] }));
    expect(next!.total).toBe(14);
  });

  it('garde les anciens résultats d’une relance à l’autre', async () => {
    faces = [6];
    const [first] = await reroll(message({ rolls: [roll(plot(1))] }));
    faces = [3];
    const [second] = await reroll(message({ rolls: [first!] }));
    expect(die(second!).results.map((r) => [r.result, r.active])).toEqual([
      [3, true],
      [6, false],
      [1, false],
    ]);
  });

  it('avantage : relance les deux dés, le choisi en tête', async () => {
    pick = (results) => {
      results[0]!.discarded = true;
      results[0]!.active = false;
    };
    faces = [1, 6];
    const test = roll(d20(10), plot(3, { number: 2, modifiers: ['p'] }));
    const [next] = await reroll(message({ rolls: [test] }));
    expect(die(next!).results.map((r) => [r.result, r.active])).toEqual([
      [6, true],
      [1, false],
      [3, false],
    ]);
    expect(next!.total).toBe(10);
  });

  it('avantage, fenêtre de choix fermée : garde le premier dé seulement', async () => {
    faces = [2, 1];
    const test = roll(d20(10), plot(3, { number: 2, modifiers: ['p'] }));
    const [next] = await reroll(message({ rolls: [test] }));
    expect(next!.total).toBe(14);
    expect(die(next!).results.map((r) => r.active)).toEqual([true, false, false]);
  });

  it('respecte le hook d’interaction du système', async () => {
    hook.mockReturnValue(false);
    const subject = message({ rolls: [roll(plot(3))] });
    button(render(subject))!.click();
    await new Promise((done) => setTimeout(done, 0));
    expect(subject.update).not.toHaveBeenCalled();
  });

  it('un double clic ne relance qu’une fois', async () => {
    faces = [6, 6];
    const subject = message({ rolls: [roll(plot(3))] });
    const element = button(render(subject))!;
    element.click();
    element.click();
    await new Promise((done) => setTimeout(done, 0));
    expect(subject.update).toHaveBeenCalledTimes(1);
  });

  it('anime le nouveau dé avec Dice So Nice, chez les mêmes destinataires', async () => {
    Object.assign(game, { dice3d: { showForRoll } });
    faces = [6];
    await reroll(message({ rolls: [roll(d20(), plot(3))], whisper: ['gm'], blind: true }));
    expect(showForRoll).toHaveBeenCalledTimes(1);
    const [shown, user, synchronize, users, blind] = showForRoll.mock.calls[0]!;
    expect((shown as FakeRoll).terms).toHaveLength(1);
    expect(user).toEqual({ isGM: false });
    expect([synchronize, users, blind]).toEqual([true, ['gm'], true]);
  });

  it('écrit le résultat même si l’animation échoue', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    showForRoll.mockRejectedValue(new Error('dsn'));
    Object.assign(game, { dice3d: { showForRoll } });
    faces = [6];
    const subject = message({ rolls: [roll(plot(3))] });
    await reroll(subject);
    expect(subject.update).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
