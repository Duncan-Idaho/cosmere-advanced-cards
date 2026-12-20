import { compilePack } from '@foundryvtt/foundryvtt-cli';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Copie à côté du code construit ce que Foundry lit : `dist/` est le dossier du module. */
function moduleFiles() {
  const files = [
    'module.json',
    'README.md',
    'LICENSE',
    ...['lang', 'styles', 'assets'].flatMap((folder) =>
      readdirSync(new URL(`./${folder}`, import.meta.url)).map((file) => `${folder}/${file}`),
    ),
  ];
  return {
    name: 'foundry-module-files',
    generateBundle(this: { emitFile(file: object): void }) {
      for (const fileName of files) {
        const source = readFileSync(new URL(`./${fileName}`, import.meta.url));
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
    // Les compendiums de module.json (bases LevelDB), compilés depuis les JSON de packs-src/.
    async writeBundle(output: { dir?: string }) {
      for (const pack of readdirSync(new URL('./packs-src', import.meta.url))) {
        const source = fileURLToPath(new URL(`./packs-src/${pack}`, import.meta.url));
        await compilePack(source, join(output.dir!, 'packs', pack));
      }
    },
  };
}

export default defineConfig({
  plugins: [moduleFiles()],
  build: {
    minify: false,
    sourcemap: true,
    lib: { entry: 'src/main.ts', formats: ['es'], fileName: () => 'cosmere-advanced-cards.js' },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
