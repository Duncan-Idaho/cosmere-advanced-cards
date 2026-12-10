// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { wrapCardRendering } from '../src/card-rendering';
import { features } from '../src/features';
import * as expandTargets from '../src/features/expand-targets';

type Mode = 'gm' | 'all' | 'none';

interface Setting {
  scope: string;
  config: boolean;
  default: Mode;
  name: string;
  hint: string;
  choices: Record<Mode, string>;
}

let settings: Map<string, Setting>;
let values: Map<string, Mode>;

beforeEach(() => {
  settings = new Map();
  values = new Map();
  vi.stubGlobal('game', {
    user: { isGM: true },
    settings: {
      register: (namespace: string, key: string, data: Setting) =>
        settings.set(`${namespace}.${key}`, data),
      get: (namespace: string, key: string) =>
        values.get(`${namespace}.${key}`) ?? settings.get(`${namespace}.${key}`)!.default,
    },
  });
  expandTargets.register();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const KEY = 'cosmere-advanced-cards.expandTargets';

/** Écrit pour le test, d'après la forme des sections repliables des cartes du système. */
function tray(inner: string, classes = 'chat-card-tray collapsible'): string {
  return `<section class="${classes}"><label>titre</label>
    <div class="collapsible-content"><div class="wrapper">${inner}</div></div></section>`;
}

const TARGETS = tray('<ul class="target-list"><li class="target">cible</li></ul>');
const OTHERS = [
  tray('<p>autre</p>'),
  tray('<ul class="target-list"></ul>', 'chat-card-section description collapsible'),
  '<div class="dice-roll collapsible"><div class="collapsible-content">dés</div></div>',
].join('');

/** Classe des messages du système : elle ajoute ses sections et leur clic de repli après le rendu de base. */
function messageClass(sections: string) {
  return class {
    async renderHTML(): Promise<HTMLElement> {
      const card = document.createElement('li');
      card.innerHTML = `<div class="message-content">${sections}</div>`;
      for (const section of card.querySelectorAll('.collapsible')) {
        section.addEventListener('click', () => section.classList.toggle('expanded'));
      }
      return card;
    }
  };
}

async function render(sections: string): Promise<HTMLElement> {
  const Message = messageClass(sections);
  wrapCardRendering(Message, { expandTargets });
  return new Message().renderHTML();
}

function asUser(isGM: boolean, mode?: Mode) {
  (game.user as { isGM: boolean }).isGM = isGM;
  if (mode) values.set(KEY, mode);
}

const expanded = (card: HTMLElement) => [...card.querySelectorAll('.expanded')];

describe('ouverture automatique des cibles', () => {
  it('est au registre des fonctions', () => {
    expect(features.expandTargets).toBe(expandTargets);
  });

  it('déclare un réglage du monde à trois valeurs, MJ seulement par défaut', () => {
    const setting = settings.get(KEY)!;
    expect(setting).toMatchObject({ scope: 'world', config: true, default: 'gm' });
    expect(Object.keys(setting.choices)).toEqual(['gm', 'all', 'none']);
  });

  it('a ses textes en anglais et en français', () => {
    const setting = settings.get(KEY)!;
    const keys = [setting.name, setting.hint, ...Object.values(setting.choices)];
    for (const lang of [en, fr] as Record<string, string>[]) {
      for (const key of keys) expect(lang[key], key).toBeTruthy();
    }
    expect(Object.keys(fr)).toEqual(Object.keys(en));
  });

  it.each([
    ['MJ', true, undefined, true],
    ['joueur', false, undefined, false],
    ['MJ', true, 'gm', true],
    ['joueur', false, 'gm', false],
    ['MJ', true, 'all', true],
    ['joueur', false, 'all', true],
    ['MJ', true, 'none', false],
    ['joueur', false, 'none', false],
  ] as const)('%s, réglage %s : section ouverte = %s', async (_who, isGM, mode, open) => {
    asUser(isGM, mode);
    const card = await render(TARGETS + OTHERS);
    expect(expanded(card)).toEqual(open ? [card.querySelector('.chat-card-tray')] : []);
  });

  it('laisse le clic du système refermer puis rouvrir la section', async () => {
    const card = await render(TARGETS);
    const section = card.querySelector<HTMLElement>('.chat-card-tray')!;
    section.click();
    expect(section.classList.contains('expanded')).toBe(false);
    section.click();
    expect(section.classList.contains('expanded')).toBe(true);
  });

  it.each([
    ['sans cibles', OTHERS],
    ['au contenu caché, sans section du système', '???'],
  ])('ne touche à rien sur une carte %s', async (_name, sections) => {
    const card = await render(sections);
    expect(expanded(card)).toEqual([]);
  });
});
