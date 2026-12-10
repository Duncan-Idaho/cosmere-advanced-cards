// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wrapCardRendering } from '../src/card-rendering';
import { registerFeatures, type CardFeature } from '../src/features';

/** Rendu de base d'une carte, écrit pour le test : le contenu seul, comme celui de Foundry. */
class BaseMessage {
  constructor(public content = 'jet') {}

  async renderHTML(options?: { canDelete?: boolean }): Promise<HTMLElement> {
    const card = document.createElement('li');
    card.dataset.canDelete = String(options?.canDelete ?? false);
    card.innerHTML = `<div class="message-content">${this.content}</div>`;
    return card;
  }
}

/** Classe d'un système, écrite pour le test : elle ajoute ses sections après le rendu de base. */
function systemMessageClass() {
  return class extends BaseMessage {
    override async renderHTML(options?: { canDelete?: boolean }): Promise<HTMLElement> {
      const card = await super.renderHTML(options);
      await Promise.resolve();
      card
        .querySelector('.message-content')!
        .insertAdjacentHTML('beforeend', '<ul class="targets"></ul>');
      return card;
    }
  };
}

function fakeFeature(overrides: Partial<CardFeature> = {}) {
  return {
    register: vi.fn(),
    isActive: vi.fn(() => true),
    onRenderCard: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('enrobage du rendu des cartes', () => {
  it('passe à chaque fonction active la carte rendue, sections du système comprises', async () => {
    const SystemMessage = systemMessageClass();
    const seen: Element[] = [];
    const feature = fakeFeature({
      onRenderCard: vi.fn((_message, html) => {
        seen.push(...html.querySelectorAll('.targets'));
      }),
    });
    wrapCardRendering(SystemMessage, { fake: feature });

    const message = new SystemMessage();
    const html = await message.renderHTML({ canDelete: true });

    expect(feature.onRenderCard).toHaveBeenCalledExactlyOnceWith(message, html);
    expect(seen).toHaveLength(1);
    expect(html.dataset.canDelete).toBe('true');
  });

  it("n'appelle pas une fonction inactive, et relit son état à chaque rendu", async () => {
    const SystemMessage = systemMessageClass();
    let active = false;
    const feature = fakeFeature({ isActive: vi.fn(() => active) });
    wrapCardRendering(SystemMessage, { fake: feature });

    await new SystemMessage().renderHTML();
    expect(feature.onRenderCard).not.toHaveBeenCalled();

    active = true;
    await new SystemMessage().renderHTML();
    expect(feature.onRenderCard).toHaveBeenCalledTimes(1);
  });

  it("n'enveloppe qu'une fois", async () => {
    const SystemMessage = systemMessageClass();
    const feature = fakeFeature();
    wrapCardRendering(SystemMessage, { fake: feature });
    wrapCardRendering(SystemMessage, { fake: feature });

    await new SystemMessage().renderHTML();
    expect(feature.onRenderCard).toHaveBeenCalledTimes(1);
  });

  it('attend une fonction asynchrone, dans l’ordre du registre', async () => {
    const SystemMessage = systemMessageClass();
    const calls: string[] = [];
    wrapCardRendering(SystemMessage, {
      first: fakeFeature({
        onRenderCard: vi.fn(async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          calls.push('first');
        }),
      }),
      second: fakeFeature({ onRenderCard: vi.fn(() => void calls.push('second')) }),
    });

    await new SystemMessage().renderHTML();
    expect(calls).toEqual(['first', 'second']);
  });

  it.each([
    [
      'une exception',
      {
        onRenderCard: vi.fn(() => {
          throw new Error('boum');
        }),
      },
    ],
    ['un rejet', { onRenderCard: vi.fn(() => Promise.reject(new Error('boum'))) }],
    [
      'isActive en échec',
      {
        isActive: vi.fn((): boolean => {
          throw new Error('boum');
        }),
      },
    ],
  ])('journalise %s sans empêcher le rendu ni les autres fonctions', async (_name, broken) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const SystemMessage = systemMessageClass();
    const other = fakeFeature();
    wrapCardRendering(SystemMessage, { broken: fakeFeature(broken), other });

    const html = await new SystemMessage().renderHTML();

    expect(html.querySelector('.targets')).not.toBeNull();
    expect(other.onRenderCard).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('broken'),
      expect.objectContaining({ message: 'boum' }),
    );
  });

  it("laisse passer l'erreur du rendu d'origine", async () => {
    class FailingMessage {
      async renderHTML(): Promise<HTMLElement> {
        throw new Error('système');
      }
    }
    const feature = fakeFeature();
    wrapCardRendering(FailingMessage, { fake: feature });

    await expect(new FailingMessage().renderHTML()).rejects.toThrow('système');
    expect(feature.onRenderCard).not.toHaveBeenCalled();
  });
});

describe('registre des fonctions', () => {
  it("enregistre chaque fonction, même après l'échec d'une autre", () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const other = fakeFeature();
    registerFeatures({
      broken: fakeFeature({
        register: vi.fn(() => {
          throw new Error('boum');
        }),
      }),
      other,
    });

    expect(other.register).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('broken'),
      expect.objectContaining({ message: 'boum' }),
    );
  });
});
