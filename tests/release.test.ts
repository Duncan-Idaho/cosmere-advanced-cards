import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import source from '../module.json';
import { releaseManifest } from '../scripts/release-manifest';

const REPO = 'https://github.com/Duncan-Idaho/cosmere-advanced-cards';

describe('manifeste de release', () => {
  it('prend la version du tag et pointe vers les publications du dépôt', () => {
    expect(releaseManifest(source, 'v0.0.1')).toEqual({
      ...source,
      version: '0.0.1',
      manifest: `${REPO}/releases/latest/download/module.json`,
      // Le zip de ce tag : une pré-release n'est jamais « latest ».
      download: `${REPO}/releases/download/v0.0.1/module.zip`,
    });
  });

  it('accepte un tag sans « v » et un suffixe de pré-version', () => {
    expect(releaseManifest(source, '1.2.3-rc.1')).toMatchObject({
      version: '1.2.3-rc.1',
      download: `${REPO}/releases/download/1.2.3-rc.1/module.zip`,
    });
  });

  it('une pré-version pointe vers son propre manifeste, pas vers la dernière stable', () => {
    expect(releaseManifest(source, 'v0.9.0', true)).toMatchObject({
      version: '0.9.0',
      manifest: `${REPO}/releases/download/v0.9.0/module.json`,
      download: `${REPO}/releases/download/v0.9.0/module.zip`,
    });
  });

  it.each(['', 'latest', 'v1.2', 'v1.2.3/..', 'v1.2.3 ', 'release-1.2.3'])(
    'refuse le tag « %s »',
    (tag) => {
      expect(() => releaseManifest(source, tag)).toThrow(/tag/);
    },
  );

  it('réécrit le module.json donné, en ligne de commande comme dans l’Action', () => {
    const folder = mkdtempSync(join(tmpdir(), 'cosmere-release-'));
    try {
      const file = join(folder, 'module.json');
      writeFileSync(file, JSON.stringify(source));
      execFileSync(process.execPath, [resolve('scripts/release-manifest.ts'), 'v0.0.2', file]);
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(releaseManifest(source, 'v0.0.2'));
      const script = resolve('scripts/release-manifest.ts');
      execFileSync(process.execPath, [script, 'v0.0.2', file, 'prerelease']);
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(
        releaseManifest(source, 'v0.0.2', true),
      );
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
