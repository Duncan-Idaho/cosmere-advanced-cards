import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../module.json';
import pkg from '../package.json';
import lock from '../package-lock.json';

const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

describe('version publiée', () => {
  it('est la même dans module.json, package.json et package-lock.json', () => {
    expect([pkg.version, lock.version, lock.packages[''].version]).toEqual(
      Array(3).fill(manifest.version),
    );
  });

  it('a ses notes de version en anglais et en français', () => {
    const section = changelog.split(/^## /m).find((part) => part.startsWith(manifest.version));
    expect(section).toMatch(/^### English$/m);
    expect(section).toMatch(/^### Français$/m);
  });

  it('s’installe par l’URL du manifeste donnée dans le README', () => {
    expect(readme).toContain(`${manifest.url}/releases/latest/download/module.json`);
    expect(readme).not.toMatch(/not published/i);
  });
});
