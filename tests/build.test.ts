import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { afterAll, describe, expect, it, vi } from 'vitest';

const outDir = mkdtempSync(join(tmpdir(), 'cosmere-advanced-cards-'));

afterAll(() => {
  vi.unstubAllGlobals();
  rmSync(outDir, { recursive: true, force: true });
});

describe('module construit', () => {
  it('contient les fichiers lus par Foundry et se charge', async () => {
    await build({ logLevel: 'silent', build: { outDir, emptyOutDir: true } });

    for (const file of [
      'module.json',
      'cosmere-advanced-cards.js',
      'lang/en.json',
      'lang/fr.json',
      'styles/cosmere-advanced-cards.css',
      'README.md',
      'LICENSE',
      'packs/actions/CURRENT',
    ]) {
      expect(existsSync(join(outDir, file)), file).toBe(true);
    }

    const hooks = new Map<string, () => void>();
    vi.stubGlobal('Hooks', {
      on: (name: string, callback: () => void) => hooks.set(name, callback),
      once: (name: string, callback: () => void) => hooks.set(name, callback),
    });
    vi.stubGlobal('console', { ...console, log: vi.fn() });
    const register = vi.fn();
    vi.stubGlobal('game', { settings: { register } });
    class ChatMessageStub {
      async renderHTML() {}
    }
    const original = ChatMessageStub.prototype.renderHTML;
    vi.stubGlobal('CONFIG', { ChatMessage: { documentClass: ChatMessageStub } });
    await import(pathToFileURL(join(outDir, 'cosmere-advanced-cards.js')).href);
    hooks.get('init')!();
    expect(register.mock.calls).toEqual([
      ['cosmere-advanced-cards', 'expandTargets', expect.objectContaining({ default: 'gm' })],
      ['cosmere-advanced-cards', 'recoverySplit', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'plotReroll', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'focusButtons', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'focusResistance', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'healActions', expect.objectContaining({ default: true })],
    ]);
    expect(ChatMessageStub.prototype.renderHTML).toBe(original);
    hooks.get('setup')!();
    expect(ChatMessageStub.prototype.renderHTML).not.toBe(original);
  }, 60_000);
});
