// @vitest-environment jsdom
// *Determined* (#68) : bouton d'opportunité sur la carte d'un test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import * as conditions from '../src/features/conditions';
import * as focusButtons from '../src/features/focus-buttons';
import { registerRollSources } from '../src/roll-sources';
import { cesDouble, type CesDouble } from './ces-double';
import { fakeRoll, type Roll } from './roll-doubles';

const FLAG = 'cosmere-advanced-cards.determined';

let values: Map<string, unknown>;
let registered: Map<string, { default: unknown }>;
let hooks: Map<string, (...args: unknown[]) => unknown>;
let actor: ReturnType<typeof fakeActor>;
let user: { isGM: boolean; targets: Set<unknown> };
let warn: ReturnType<typeof vi.fn>;
let interact: ReturnType<typeof vi.fn>;

const format = (key: string, data: Record<string, string> = {}) =>
  key === 'COSMERE.Status.Determined'
    ? 'Determined'
    : ((en as Record<string, string>)[key] ?? key).replace(
        /\{(\w+)\}/g,
        (_, name: string) => data[name]!,
      );

let ces: CesDouble;
let update: ReturnType<typeof vi.fn>;

const fakeActor = ({ determined = true, isOwner = true } = {}) => ({
  uuid: 'Actor.a',
  isOwner,
  statuses: new Set(determined ? ['determined'] : []),
});

/** L'effet qui porte l'état ; `removable` faux : il est dans un objet, que le socle laisse. */
const carried = (removable: boolean) =>
  ces.api.states.get.mockReturnValue({
    instances: [{ active: true, removable, effect: 'Effect.d' }],
  });

beforeEach(() => {
  values = new Map();
  registered = new Map();
  hooks = new Map();
  actor = fakeActor();
  ces = cesDouble();
  update = vi.fn(async () => {});
  carried(true);
  ces.api.states.remove.mockImplementation(async () => actor.statuses.delete('determined'));
  user = { isGM: false, targets: new Set() };
  warn = vi.fn();
  interact = vi.fn(() => true);
  vi.stubGlobal('game', {
    user,
    modules: ces.modules,
    i18n: { format, localize: format },
    settings: {
      register: (namespace: string, key: string, data: { default: unknown }) =>
        registered.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(key) ?? registered.get(`${namespace}.${key}`)!.default,
    },
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, callback: (...args: unknown[]) => unknown) => hooks.set(name, callback),
    once: () => {},
    call: interact,
  });
  vi.stubGlobal('ChatMessage', { getSpeakerActor: () => actor });
  vi.stubGlobal('fromUuid', async (uuid: string) => (uuid === 'Effect.d' ? { update } : actor));
  vi.stubGlobal('ui', { notifications: { warn } });
  conditions.register();
  registered.set('cosmere-rpg.applyButtonsTo', { default: 'SelectedOnly' });
  focusButtons.register();
  registerRollSources();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function skillRoll(): Roll {
  const roll = fakeRoll({ advantageMode: 'none' });
  const config = { data: { skill: { id: 'ath' }, context: 'Skill' }, messageData: { speaker: {} } };
  hooks.get('cosmere-rpg.preSkillRoll')!(roll, undefined, config);
  roll.evaluate();
  return roll;
}

function fakeMessage(roll: Roll, { isAuthor = true, visible = true } = {}) {
  const flags = new Map<string, unknown>();
  return {
    rolls: [roll],
    isAuthor,
    isContentVisible: visible,
    getFlag: (scope: string, key: string) => flags.get(`${scope}.${key}`),
    setFlag: vi.fn(async (scope: string, key: string, value: unknown) => {
      flags.set(`${scope}.${key}`, value);
    }),
    flags,
  };
}

type Message = ReturnType<typeof fakeMessage>;

/** La carte rendue : un total retenu et un écarté, puis les fonctions dans l'ordre du registre. */
function render(message: Message, total = 'complication'): HTMLElement {
  const html = document.createElement('div');
  html.innerHTML = `<div class="chat-card"><section class="chat-card-section skill">
    <h4 class="dice-total ignored">3</h4><h4 class="dice-total ${total}">12</h4></section></div>`;
  focusButtons.onRenderCard(message as never, html);
  conditions.onRenderCard(message as never, html);
  return html;
}

const offer = (html: HTMLElement) => html.querySelector<HTMLButtonElement>('[data-cac-determined]');
const focus = (html: HTMLElement) =>
  [...html.querySelectorAll<HTMLElement>('[data-cac-focus]')].map((b) => b.dataset.cacFocus);
const lines = (html: HTMLElement) =>
  [...html.querySelectorAll('.cac-roll-source')].map((line) => line.textContent);

async function click(html: HTMLElement): Promise<void> {
  offer(html)!.click();
  await new Promise((resolve) => setTimeout(resolve));
}

describe('bouton de Determined', () => {
  it('sur la carte d’un test lancé avec l’état, pour l’auteur et le MJ seulement', () => {
    const roll = skillRoll();
    expect(offer(render(fakeMessage(roll)))!.textContent).toBe('Determined: add an opportunity');
    expect(offer(render(fakeMessage(roll, { isAuthor: false })))).toBeNull();
    user.isGM = true;
    expect(offer(render(fakeMessage(roll, { isAuthor: false })))).not.toBeNull();
    expect(offer(render(fakeMessage(roll, { visible: false })))).toBeNull();
  });

  it('rien sans l’état au moment du jet, même s’il arrive ensuite ; rien réglage coupé', () => {
    actor = fakeActor({ determined: false });
    const roll = skillRoll();
    actor.statuses.add('determined');
    expect(offer(render(fakeMessage(roll)))).toBeNull();
    values.set('conditions', false);
    expect(offer(render(fakeMessage(skillRoll())))).toBeNull();
  });

  it('au clic : état retiré, opportunité sur la carte et +1 focus, plus de bouton', async () => {
    const message = fakeMessage(skillRoll());
    const before = render(message);
    expect(focus(before)).toEqual([]);
    await click(before);
    expect(ces.api.states.remove).toHaveBeenCalledWith(actor, 'Effect.d', expect.anything());
    expect(message.flags.get(FLAG)).toBe(true);

    const after = render(message);
    expect(offer(after)).toBeNull();
    expect(focus(after)).toEqual(['1']);
    expect(lines(after)).toEqual([
      'Determined: opportunity added to this test, condition removed.',
    ]);
    const [ignored, kept] = after.querySelectorAll('.dice-total');
    expect(kept!.className).toBe('dice-total opportunity');
    expect(kept!.querySelector<HTMLElement>('.cosmere-icon.opportunity')!.dataset.tooltip).toBe(
      'cosmere-advanced-cards.focusButtons.plot.opportunity',
    );
    expect(ignored!.childElementCount).toBe(0);
  });

  it('état retiré entre le jet et le clic : rien ajouté, et c’est dit', async () => {
    const message = fakeMessage(skillRoll());
    actor.statuses.clear();
    await click(render(message));
    expect(message.setFlag).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      'Determined: the condition has already been removed, nothing added.',
    );
  });

  it('une opportunité déjà sur le jet : le bouton reste', () => {
    const roll = Object.assign(skillRoll(), { opportunitiesCount: 1 });
    const html = render(fakeMessage(roll), 'opportunity');
    expect(offer(html)).not.toBeNull();
    expect(focus(html)).toEqual(['1']);
  });

  it('deux cartes cliquées à la suite : une seule opportunité', async () => {
    const [first, second] = [fakeMessage(skillRoll()), fakeMessage(skillRoll())];
    offer(render(first))!.click();
    await click(render(second));
    expect(first.setFlag).toHaveBeenCalledOnce();
    expect(second.setFlag).not.toHaveBeenCalled();
  });

  it('état porté par un objet : son effet est désactivé', async () => {
    carried(false);
    const message = fakeMessage(skillRoll());
    await click(render(message));
    expect(update).toHaveBeenCalledWith({ disabled: true });
    expect(ces.api.states.remove).not.toHaveBeenCalled();
    expect(message.flags.get(FLAG)).toBe(true);
  });

  it('personnage non modifiable ou refus d’un autre module : rien', async () => {
    const message = fakeMessage(skillRoll());
    interact.mockReturnValueOnce(false);
    await click(render(message));
    actor.isOwner = false;
    await click(render(message));
    expect(ces.api.states.remove).not.toHaveBeenCalled();
    expect(message.setFlag).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('mêmes clés dans les deux langues', () => {
    expect(Object.keys(fr)).toEqual(Object.keys(en));
  });
});
