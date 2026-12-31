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
    ]) {
      expect(existsSync(join(outDir, file)), file).toBe(true);
    }

    // Plusieurs écouteurs par hook, comme dans Foundry.
    const hooks = new Map<string, (() => void)[]>();
    const listen = (name: string, callback: () => void) =>
      hooks.set(name, [...(hooks.get(name) ?? []), callback]);
    const call = (name: string) => {
      for (const callback of [...hooks.get(name)!]) callback();
    };
    vi.stubGlobal('Hooks', { on: listen, once: listen });
    vi.stubGlobal('console', { ...console, log: vi.fn() });
    const register = vi.fn();
    vi.stubGlobal('game', { settings: { register } });
    class ChatMessageStub {
      async renderHTML() {}
    }
    const original = ChatMessageStub.prototype.renderHTML;
    vi.stubGlobal('CONFIG', {
      ChatMessage: { documentClass: ChatMessageStub },
      Actor: { documentClass: class {} },
      ActiveEffect: { documentClass: class {} },
      Dice: {
        rolls: [
          class {
            get total() {
              return 0;
            }
            get hasRolledOpportunity() {
              return false;
            }
          },
        ],
      },
    });
    await import(pathToFileURL(join(outDir, 'cosmere-advanced-cards.js')).href);
    // Inscrit dès le chargement : l'`init` du socle peut passer avant le nôtre.
    expect(hooks.has('cosmere-enhanced-system.init')).toBe(true);
    call('init');
    expect(register.mock.calls).toEqual([
      ['cosmere-advanced-cards', 'expandTargets', expect.objectContaining({ default: 'gm' })],
      ['cosmere-advanced-cards', 'recoverySplit', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'plotReroll', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'focusButtons', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'focusResistance', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'healActions', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'shardbladeInjury', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'stances', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'stancesRolls', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'stancesVigilant', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'stancesPositions', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'stancesStoneCost', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'conditions', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'stateDurations', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'offhandStrike', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'dialogRollMode', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'stanceReactions', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'afflictedButton', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'zeroHealth', expect.objectContaining({ default: true })],
      [
        'cosmere-advanced-cards',
        'surprisedWeapons',
        expect.objectContaining({ default: 'unequip' }),
      ],
      ['cosmere-advanced-cards', 'raiseStakes', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'ruleCards', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'statesOnDamage', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'infusions', expect.objectContaining({ type: Boolean })],
      ['cosmere-advanced-cards', 'bindingReinfuse', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'regainConsciousness', expect.objectContaining({ default: true })],
      ['cosmere-advanced-cards', 'skillActions', expect.objectContaining({ default: true })],
    ]);
    expect(ChatMessageStub.prototype.renderHTML).toBe(original);
    call('setup');
    expect(ChatMessageStub.prototype.renderHTML).not.toBe(original);
  }, 60_000);
});
