// @vitest-environment jsdom
// Le soin d'une infusion en manuel (#169) : sa carte, qui la lit, et le bouton qui ne sert qu'une fois.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import type { RuleEvent } from '../src/ces';
import { drawHeal, onHeal } from '../src/features/infusions/heal';
import { cesDouble, type CesDouble } from './ces-double';

const EFFECT = 'Actor.ally.ActiveEffect.regrowth';

const text = (key: string, data: Record<string, string> = {}) =>
  ((en as Record<string, string>)[key] ?? key).replace(
    /\{(\w+)\}/g,
    (_, name: string) => data[name]!,
  );

interface Posted {
  content: string;
  whisper: string[];
  flags: Record<string, Record<string, unknown>>;
}

let ces: CesDouble;
let user: { id: string; isGM: boolean };
let posted: Posted[];
let flags: Record<string, unknown>;
let documents: Map<string, object>;
let ally: { type: string };

beforeEach(() => {
  ces = cesDouble();
  posted = [];
  user = { id: 'me', isGM: false };
  flags = { infusion: { points: 2 } };
  const bearer = {
    uuid: 'Actor.ally',
    name: 'Shallan',
    type: 'character',
    get isOwner() {
      return user.isGM || user.id === 'me';
    },
    testUserPermission: ({ id }: { id: string }) => id === 'me',
  };
  ally = bearer;
  documents = new Map<string, object>([
    [bearer.uuid, bearer],
    [EFFECT, { name: 'Regrowth [2]', getFlag: (_: string, key: string) => flags[key] }],
  ]);
  vi.stubGlobal('game', {
    get user() {
      return user;
    },
    i18n: { format: text, localize: text },
    modules: ces.modules,
    users: [
      { id: 'me', isGM: false },
      { id: 'other', isGM: false },
      { id: 'gm', isGM: true },
    ],
    messages: {
      get contents() {
        return posted.map(message);
      },
    },
  });
  vi.stubGlobal('Hooks', { on: vi.fn(), call: () => true });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => documents.get(uuid) ?? null);
  vi.stubGlobal('ChatMessage', {
    getSpeaker: () => ({}),
    create: async (data: Posted) => void posted.push(data),
  });
});

afterEach(() => vi.unstubAllGlobals());

const message = (data: Posted) => ({
  id: 'msg',
  isContentVisible: true,
  getFlag: (scope: string, key: string) => data.flags[scope]?.[key],
});

const event = (data: object = {}, phase = 'due') =>
  ({
    rule: 'infusion.heal',
    phase,
    request: {
      rule: 'infusion.heal',
      actor: 'Actor.ally',
      combat: 'c1',
      data: { effect: EFFECT, round: 2, speed: 'fast', boss: false, ...data },
    },
  }) as unknown as RuleEvent;

function render(): HTMLElement {
  const html = document.createElement('li');
  html.innerHTML = posted[0]!.content;
  drawHeal(message(posted[0]!) as never, html);
  return html;
}
const button = () => render().querySelector('button');

describe('la carte du soin', () => {
  it('pour les propriétaires de la cible et le MJ, sans les points ni l’auteur', async () => {
    await onHeal(event());
    expect(posted[0]!.whisper).toEqual(['me', 'gm']);
    expect(render().textContent).toContain('Regeneration');
    expect(render().textContent).toContain('Shallan');
    expect(render().textContent).not.toContain('[2]');
  });

  it('cible adversaire : le MJ seul', async () => {
    ally.type = 'adversary';
    await onHeal(event());
    expect(posted[0]!.whisper).toEqual(['gm']);
  });

  it('rien en auto, ni une seconde fois pour le même tour après un retour en arrière', async () => {
    await onHeal(event({}, 'done'));
    expect(posted).toHaveLength(0);
    await onHeal(event());
    await onHeal(event());
    expect(posted).toHaveLength(1);
    await onHeal(event({ round: 3 }));
    expect(posted).toHaveLength(2);
  });
});

describe('le bouton', () => {
  it('joue la règle du socle avec la demande gardée', async () => {
    await onHeal(event());
    button()!.click();
    await vi.waitFor(() => expect(ces.api.rules.run).toHaveBeenCalledWith(event().request));
  });

  it('éteint une fois soigné, ce tour ou un suivant, et si l’infusion est finie', async () => {
    await onHeal(event());
    expect(button()!.disabled).toBe(false);
    flags.healed = { combat: 'c1', round: 1, speed: 'fast' };
    expect(button()!.disabled).toBe(false);
    flags.healed = { combat: 'c1', round: 2, speed: 'fast' };
    expect(button()!.disabled).toBe(true);
    expect(render().textContent).toContain('Healed.');
    flags.healed = { combat: 'c1', round: 3, speed: 'fast' };
    expect(button()!.disabled).toBe(true);
    documents.delete(EFFECT);
    expect(button()!.disabled).toBe(true);
    expect(render().textContent).not.toContain('Healed.');
  });

  it('boss : le second tour soigne encore', async () => {
    await onHeal(event({ speed: 'slow', boss: true }));
    flags.healed = { combat: 'c1', round: 2, speed: 'fast' };
    expect(button()!.disabled).toBe(false);
    flags.healed = { combat: 'c1', round: 2, speed: 'slow' };
    expect(button()!.disabled).toBe(true);
  });

  it('absent chez qui ne possède pas la cible ; rien de fait : il ressert', async () => {
    await onHeal(event());
    ces.api.rules.run.mockResolvedValue(null);
    const one = button()!;
    one.click();
    await vi.waitFor(() => expect(ui.notifications!.warn).toHaveBeenCalled());
    await vi.waitFor(() => expect(one.disabled).toBe(false));
    user = { id: 'other', isGM: false };
    expect(button()).toBeNull();
  });
});
