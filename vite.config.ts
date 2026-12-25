import { readdirSync, readFileSync } from 'node:fs';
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
  };
}

export default defineConfig({
  plugins: [moduleFiles()],
  build: {
    minify: false,
    sourcemap: true,
    lib: { entry: 'src/main.ts', formats: ['es'], fileName: () => 'cosmere-advanced-cards.js' },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    // Le socle est une dépendance en TypeScript : ses vraies règles servent de doublure (tests/ces-double.ts).
    server: { deps: { inline: ['cosmere-enhanced-system'] } },
  },
});
