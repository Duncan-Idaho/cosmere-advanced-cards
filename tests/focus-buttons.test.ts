// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { features } from '../src/features';
import * as focusButtons from '../src/features/focus-buttons';

const SETTING = 'cosmere-advanced-cards.focusButtons';
const RESIST = 'cosmere-advanced-cards.focusResistance';
const APPLY_TO = 'cosmere-rpg.applyButtonsTo';
const SKIP = 'cosmere-rpg.skipDamageModDialogByDefault';

let values: Map<string, unknown>;
let registered: Map<string, Record<string, unknown>>;
let downKeys: Set<string>;
let targeted: Set<unknown>;
let controlled: unknown[];
let hook: ReturnType<typeof vi.fn>;
let prompt: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.fn>;

beforeEach(() => {
  registered = new Map();
  values = new Map<string, unknown>([
    [APPLY_TO, 0],
    [SKIP, true],
  ]);
  downKeys = new Set();
  targeted = new Set();
  controlled = [];
  hook = vi.fn(() => true);
  prompt = vi.fn();
  warn = vi.fn();
  vi.stubGlobal('game', {
    user: { targets: targeted },
    i18n: {
      localize: (key: string) => (fr as Record<string, string>)[key] ?? key,
      format: (key: string, data: Record<string, string>) =>
        (fr as Record<string, string>)[key]!.replace('{who}', data.who!),
    },
    keyboard: { downKeys },
    keybindings: {
      get: () => ((values.get('keys') as string[]) ?? ['AltLeft']).map((key) => ({ key })),
    },
    settings: {
      register: (namespace: string, key: string, data: Record<string, unknown>) =>
        registered.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(`${namespace}.${key}`) ?? registered.get(`${namespace}.${key}`)!.default,
    },
  });
  vi.stubGlobal('canvas', { tokens: { controlled } });
  vi.stubGlobal('Hooks', { call: hook });
  vi.stubGlobal('ui', { notifications: { warn } });
  vi.stubGlobal('foundry', { applications: { api: { DialogV2: { prompt } } } });
  focusButtons.register();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Jet de test du système : il compte lui-même d20 et dé d'intrigue. */
const d20 = (opportunities = 0, complications = 0) => ({
  opportunitiesCount: opportunities,
  complicationsCount: complications,
  dice: [],
});

/** Jet sans compteurs (`/r 1dp`, `/r 1d6 + 1dp`) : seuls ses dés parlent. */
const plot = (result: { success?: boolean; failure?: boolean; discarded?: boolean }) => ({
  dice: [{ faces: 6, isPlotDie: true, results: [result] }],
});

const d6 = () => ({ dice: [{ faces: 6, results: [{ success: true, failure: true }] }] });

interface MessageOptions {
  rolls?: unknown[];
  targets?: number;
  visible?: boolean;
}

function message({ rolls = [], targets = 0, visible = true }: MessageOptions = {}): ChatMessage {
  return {
    rolls,
    isContentVisible: visible,
    getFlag: (scope: string, key: string) =>
      scope === 'cosmere-rpg' && key === 'message.targets'
        ? Array.from({ length: targets }, () => ({}))
        : undefined,
  } as unknown as ChatMessage;
}

interface CardOptions {
  /** Section du test de compétence. */
  skill?: boolean;
  /** Section des dégâts, avec ses boutons d'application sauf `applyButtons: false`. */
  damage?: boolean;
  applyButtons?: boolean;
}

/** Une carte du système : ses sections dans l'ordre de `enrichCardContent`, la section des cibles en dernier. */
function card({
  skill = false,
  damage = false,
  applyButtons = true,
}: CardOptions = {}): HTMLElement {
  const element = document.createElement('li');
  const roll = '<div class="dice-roll"><h4 class="dice-total">12</h4></div>';
  const footer = applyButtons
    ? '<div class="apply-buttons"><button data-action="reduce-focus">-1</button></div>'
    : '';
  const sections = [
    skill ? `<section class="chat-card-section skill">${roll}</section>` : '',
    damage ? `<section class="chat-card-section damage">${roll}${footer}</section>` : '',
    '<div class="chat-card-tray targets"></div>',
  ];
  element.innerHTML = `<div class="message-content"><div class="chat-card">${sections.join('')}</div></div>`;
  return element;
}

const buttons = (html: HTMLElement) =>
  [...html.querySelectorAll<HTMLButtonElement>('[data-cac-focus]')].map((button) =>
    Number(button.dataset.cacFocus),
  );

function render(options: MessageOptions, html = card()): HTMLElement {
  focusButtons.onRenderCard(message(options), html);
  return html;
}

function actor(value: number, { max = 4, isOwner = true } = {}) {
  const document = {
    isOwner,
    system: { resources: { foc: { value, max: { value: max } } } },
    update: vi.fn(async (data: Record<string, number>) => {
      document.system.resources.foc.value = data['system.resources.foc.value']!;
    }),
  };
  return document;
}

const focus = (subject: ReturnType<typeof actor>) => subject.system.resources.foc.value;

/** Clique le bouton et laisse l'application se terminer. */
async function click(html: HTMLElement, delta: number): Promise<void> {
  html.querySelector<HTMLButtonElement>(`[data-cac-focus="${delta}"]`)!.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('réglage', () => {
  it('est au registre des fonctions', () => {
    expect(features.focusButtons).toBe(focusButtons);
  });

  it('passe après la répartition, qui retire le −1 du système de la carte de Recover', () => {
    const order = Object.keys(features);
    expect(order.indexOf('focusButtons')).toBeGreaterThan(order.indexOf('recoverySplit'));
  });

  it('déclare un réglage du monde, activé par défaut', () => {
    expect(registered.get(SETTING)).toMatchObject({
      scope: 'world',
      config: true,
      type: Boolean,
      default: true,
    });
    expect(focusButtons.isActive()).toBe(true);
    values.set(SETTING, false);
    expect(focusButtons.isActive()).toBe(false);
  });

  it('a ses textes en anglais et en français', () => {
    const keys = [
      registered.get(SETTING)!.name,
      registered.get(SETTING)!.hint,
      'cosmere-advanced-cards.focusButtons.dialog.title',
      'cosmere-advanced-cards.focusButtons.dialog.modifier',
      'cosmere-advanced-cards.focusButtons.notOwner',
    ] as string[];
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of keys) expect(lang[key], key).toBeTruthy();
    }
    expect(Object.keys(fr)).toEqual(Object.keys(en));
  });
});

describe('boutons proposés', () => {
  it.each([
    ['un jet sans rien', { rolls: [d20()] }, []],
    ['une opportunité', { rolls: [d20(1)] }, [1]],
    ['une complication', { rolls: [d20(0, 1)] }, [-1]],
    ['les deux', { rolls: [d20(1, 1)] }, [1, -1]],
    ['plusieurs de chaque : un seul jeu', { rolls: [d20(2, 2), d20(1, 1)] }, [1, -1]],
    ['une opportunité du dé d’intrigue seul', { rolls: [plot({ success: true })] }, [1]],
    ['une complication du dé d’intrigue seul', { rolls: [plot({ failure: true })] }, [-1]],
    ['un dé d’intrigue écarté', { rolls: [plot({ success: true, discarded: true })] }, []],
    ['un d6 ordinaire', { rolls: [d6()] }, []],
    ['une opportunité hors du premier jet', { rolls: [d20(), plot({ success: true })] }, [1]],
    ['des cibles sans complication', { rolls: [d20()], targets: 2 }, [-1, -2, -4]],
    ['des cibles et tout le reste', { rolls: [d20(1, 1)], targets: 1 }, [1, -1, -2, -4]],
    ['aucun jet, des cibles', { targets: 1 }, []],
  ] as const)('%s', (_name, options, expected) => {
    expect(buttons(render(options as unknown as MessageOptions))).toEqual(expected);
  });

  it('ne double pas le −1 du système d’une carte de dégâts', () => {
    const html = render({ rolls: [d20(1, 1)], targets: 1 }, card({ damage: true }));
    expect(buttons(html)).toEqual([1, -2, -4]);
    expect(buttons(render({ rolls: [d20(0, 1)] }, card({ damage: true })))).toEqual([]);
  });

  it('n’ajoute rien quand le contenu de la carte est caché', () => {
    expect(buttons(render({ rolls: [d20(1, 1)], targets: 1, visible: false }))).toEqual([]);
  });
});

describe('infobulles', () => {
  const tooltips = (html: HTMLElement) =>
    [...html.querySelectorAll<HTMLElement>('[data-cac-focus]')].map((b) => b.dataset.tooltip);

  it('disent l’effet et à qui il va', () => {
    expect(tooltips(render({ rolls: [d20(1)], targets: 1 }))).toEqual([
      'Regagner 1 focus (jeton sélectionné)',
      'Perdre 1 focus (jeton sélectionné)',
      "Perdre 2 focus pour résister à l'influence (jeton sélectionné)",
      'Perdre 4 focus pour résister à un argument très fort (jeton sélectionné)',
    ]);
  });

  it.each([
    ['TargetedOnly', 'jeton ciblé', "Ciblez d'abord un jeton."],
    [2, 'jetons sélectionnés et ciblés', "Sélectionnez ou ciblez d'abord un jeton."],
    ['3', 'jeton sélectionné, sinon ciblé', "Sélectionnez ou ciblez d'abord un jeton."],
    [
      'PrioritizeTargeted',
      'jeton ciblé, sinon sélectionné',
      "Sélectionnez ou ciblez d'abord un jeton.",
    ],
  ])('suivent le réglage du système : %s', async (mode, who, warning) => {
    values.set(APPLY_TO, mode);
    const html = render({ rolls: [d20(0, 1)] });
    expect(tooltips(html)).toEqual([`Perdre 1 focus (${who})`]);
    await click(html, -1);
    expect(warn).toHaveBeenCalledExactlyOnceWith(warning);
  });

  it('expliquent les symboles d’opportunité et de complication, sans cible ni bouton', () => {
    const symbols = () => {
      const html = card({ skill: true });
      html.querySelector('.dice-total')!.innerHTML =
        '<span class="cosmere-icon opportunity"></span><span class="cosmere-icon complication"></span>';
      html
        .querySelector('.dice-roll')!
        .insertAdjacentHTML(
          'beforeend',
          ['dp_op', 'dp_c2', 'dp_c4']
            .map((name) => `<img src="systems/x/dice/${name}.svg">`)
            .join(''),
        );
      return html;
    };
    const read = (html: HTMLElement) =>
      [...html.querySelectorAll<HTMLElement>('.cosmere-icon, img')].map((e) => e.dataset.tooltip);
    const [good, bad] = ['opportunity', 'complication'].map(
      (outcome) => `cosmere-advanced-cards.focusButtons.plot.${outcome}`,
    );
    expect(read(render({ rolls: [d20()] }, symbols()))).toEqual([good, bad, good, bad, bad]);
    expect(read(render({ rolls: [d20()], visible: false }, symbols()))).toEqual(
      Array(5).fill(undefined),
    );
    for (const lang of [en, fr] as Record<string, string>[]) {
      expect(lang[good!]).toBeTruthy();
      expect(lang[bad!]).toBeTruthy();
    }
  });
});

describe('placement', () => {
  const bar = (html: HTMLElement) => html.querySelector('.cac-focus-buttons')!;

  it('attaque : dans la section des dégâts, juste après les boutons du système', () => {
    const html = render({ rolls: [d20()], targets: 1 }, card({ skill: true, damage: true }));
    expect(bar(html).parentElement!.matches('.chat-card-section.damage')).toBe(true);
    expect(bar(html).previousElementSibling!.matches('.apply-buttons')).toBe(true);
  });

  it('attaque sans boutons du système (réglage du système) : en bas de la section des dégâts', () => {
    const html = render(
      { rolls: [d20()], targets: 1 },
      card({ damage: true, applyButtons: false }),
    );
    expect(bar(html).parentElement!.matches('.chat-card-section.damage')).toBe(true);
    expect(buttons(html)).toEqual([-1, -2, -4]);
  });

  it('test de compétence : dans la section du test, sous le total', () => {
    const html = render({ rolls: [d20()], targets: 1 }, card({ skill: true }));
    expect(bar(html).parentElement!.matches('.chat-card-section.skill')).toBe(true);
    expect(bar(html).previousElementSibling!.matches('.dice-roll')).toBe(true);
  });

  it('carte du système sans jet de test ni dégâts : à la fin de la carte', () => {
    const html = render({ rolls: [d20()], targets: 1 });
    expect(bar(html).matches('.chat-card > :last-child')).toBe(true);
  });

  it('dé d’intrigue seul : sous le résultat', () => {
    const plain = document.createElement('li');
    plain.innerHTML = '<div class="message-content"><div class="dice-roll"></div></div>';
    render({ rolls: [plot({ success: true })] }, plain);
    expect(bar(plain).matches('.message-content > :last-child')).toBe(true);
    expect(bar(plain).previousElementSibling!.matches('.dice-roll')).toBe(true);
  });
});

describe('option « afficher −2 et −4 »', () => {
  it('est un réglage du monde, activé par défaut, avec ses textes', () => {
    const setting = registered.get(RESIST)!;
    expect(setting).toMatchObject({ scope: 'world', config: true, type: Boolean, default: true });
    for (const lang of [en, fr] as Record<string, string>[]) {
      expect(lang[setting.name as string]).toBeTruthy();
      expect(lang[setting.hint as string]).toBeTruthy();
    }
  });

  it('désactivée : seul −1 reste sur une carte avec cibles', () => {
    values.set(RESIST, false);
    expect(buttons(render({ rolls: [d20()], targets: 1 }))).toEqual([-1]);
    expect(buttons(render({ rolls: [d20(1, 1)], targets: 1 }))).toEqual([1, -1]);
    const attack = render({ rolls: [d20()], targets: 1 }, card({ damage: true }));
    expect(attack.querySelector('.cac-focus-buttons')).toBeNull();
  });
});

describe('clic', () => {
  const token = (subject: ReturnType<typeof actor>) => ({ actor: subject });

  it('ajoute 1 focus aux jetons sélectionnés, sans fenêtre, et rien tout seul', async () => {
    const [first, second] = [actor(1), actor(2)];
    controlled.push(token(first), token(second));
    const html = render({ rolls: [d20(1)] });
    expect(first.update).not.toHaveBeenCalled();

    await click(html, 1);
    expect([focus(first), focus(second)]).toEqual([2, 3]);
    expect(prompt).not.toHaveBeenCalled();
    await click(html, 1);
    expect([focus(first), focus(second)]).toEqual([3, 4]);
  });

  it.each([
    [-1, 3],
    [-2, 2],
    [-4, 0],
  ])('retire le focus : %s', async (delta, left) => {
    const subject = actor(4);
    controlled.push(token(subject));
    await click(render({ rolls: [d20()], targets: 1 }), delta);
    expect(focus(subject)).toBe(left);
  });

  it('reste entre 0 et le maximum', async () => {
    const [empty, full] = [actor(1), actor(4)];
    controlled.push(token(empty));
    const html = render({ rolls: [d20(1)], targets: 1 });
    await click(html, -4);
    expect(focus(empty)).toBe(0);
    controlled.splice(0, 1, token(full));
    await click(html, 1);
    expect(focus(full)).toBe(4);
  });

  it.each([
    ['sélectionnés (0)', 0, ['selected']],
    ['ciblés (1)', 1, ['targeted']],
    ['les deux (2)', 2, ['selected', 'targeted']],
    ['sélection prioritaire (3)', 3, ['selected']],
    ['cible prioritaire (4)', 4, ['targeted']],
    // Cosmere 3.2.0 range le réglage en texte une fois la fenêtre des réglages enregistrée.
    ['sélectionnés, en texte', '0', ['selected']],
    ['ciblés, en texte', '1', ['targeted']],
    ['les deux, en texte', '2', ['selected', 'targeted']],
    ['sélection prioritaire, en texte', '3', ['selected']],
    ['cible prioritaire, en texte', '4', ['targeted']],
    // Cosmere 3.2.1 le range en mot.
    ['SelectedOnly', 'SelectedOnly', ['selected']],
    ['TargetedOnly', 'TargetedOnly', ['targeted']],
    ['SelectedAndTargeted', 'SelectedAndTargeted', ['selected', 'targeted']],
    ['PrioritizeSelected', 'PrioritizeSelected', ['selected']],
    ['PrioritizeTargeted', 'PrioritizeTargeted', ['targeted']],
    ['valeur illisible', 'abc', ['selected']],
  ])('suit applyButtonsTo : %s', async (_name, mode, expected) => {
    const actors = { selected: actor(3), targeted: actor(3) };
    values.set(APPLY_TO, mode);
    controlled.push(token(actors.selected));
    targeted.add(token(actors.targeted));
    await click(render({ rolls: [d20()], targets: 1 }), -1);
    const changed = Object.entries(actors)
      .filter(([, a]) => focus(a) === 2)
      .map(([n]) => n);
    expect(changed).toEqual(expected);
    // La sélection et les cibles de l'utilisateur restent.
    expect(controlled).toHaveLength(1);
    expect(targeted.size).toBe(1);
  });

  it.each([
    ['sélection prioritaire sans sélection', 3, 'targeted'],
    ['cible prioritaire sans cible', 4, 'selected'],
  ] as const)('%s : se replie sur l’autre', async (_name, mode, other) => {
    const subject = actor(3);
    values.set(APPLY_TO, mode);
    if (other === 'targeted') targeted.add(token(subject));
    else controlled.push(token(subject));
    await click(render({ rolls: [d20()], targets: 1 }), -1);
    expect(focus(subject)).toBe(2);
  });

  it('prévient quand aucun jeton ne convient', async () => {
    await click(render({ rolls: [d20()], targets: 1 }), -1);
    expect(warn).toHaveBeenCalledExactlyOnceWith("Sélectionnez d'abord un jeton.");
  });

  it('laisse les acteurs que l’utilisateur ne possède pas', async () => {
    const [mine, theirs] = [actor(3), actor(3, { isOwner: false })];
    controlled.push(token(mine), token(theirs));
    await click(render({ rolls: [d20()], targets: 1 }), -1);
    expect(focus(mine)).toBe(2);
    expect(theirs.update).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Vous ne pouvez changer que le focus de vos personnages.',
    );
  });

  it.each([
    ['le réglage du système', false, false],
    ['la touche du système', true, true],
  ])('ouvre la fenêtre de modificateur avec %s', async (_name, skip, key) => {
    values.set(SKIP, skip);
    if (key) downKeys.add('AltLeft');
    prompt.mockResolvedValue(2);
    const subject = actor(4);
    controlled.push(token(subject));
    await click(render({ rolls: [d20()], targets: 1 }), -1);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(focus(subject)).toBe(1);
  });

  // Foundry vide `downKeys` quand un bouton prend le focus (`keyboard-manager.mjs`, `_onFocusIn`).
  it.each([
    ['AltLeft', { altKey: true }],
    ['ShiftRight', { shiftKey: true }],
    ['ControlLeft', { ctrlKey: true }],
    ['OsLeft', { metaKey: true }],
  ])('lit la touche %s sur le clic quand Foundry l’a oubliée', async (key, held) => {
    values.set('keys', [key]);
    prompt.mockResolvedValue(1);
    const subject = actor(4);
    controlled.push(token(subject));
    const html = render({ rolls: [d20()], targets: 1 });
    html
      .querySelector('[data-cac-focus="-1"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, ...held }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(focus(subject)).toBe(2);
  });

  it('ignore une touche de modification qui n’est pas celle du système', async () => {
    const subject = actor(4);
    controlled.push(token(subject));
    const html = render({ rolls: [d20()], targets: 1 });
    html
      .querySelector('[data-cac-focus="-1"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(prompt).not.toHaveBeenCalled();
    expect(focus(subject)).toBe(3);
  });

  it('n’applique rien si la fenêtre est fermée', async () => {
    values.set(SKIP, false);
    prompt.mockResolvedValue(null);
    const subject = actor(4);
    controlled.push(token(subject));
    await click(render({ rolls: [d20()], targets: 1 }), -1);
    expect(subject.update).not.toHaveBeenCalled();
  });

  it('respecte le hook d’interaction du système', async () => {
    hook.mockReturnValue(false);
    const subject = actor(3);
    controlled.push(token(subject));
    await click(render({ rolls: [d20()], targets: 1 }), -1);
    expect(hook).toHaveBeenCalledWith(
      'cosmere-rpg.chatMessageInteract',
      expect.anything(),
      expect.anything(),
    );
    expect(subject.update).not.toHaveBeenCalled();
  });
});
