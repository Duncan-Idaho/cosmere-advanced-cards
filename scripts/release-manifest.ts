// Écrit dans module.json ce qui n'est connu qu'à la publication : version (le tag), manifest et download.
// Lancé par .github/workflows/release.yml : node scripts/release-manifest.ts <tag> <module.json> [prerelease]
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** « v1.2.3 » ou « 1.2.3 », avec un suffixe de pré-version éventuel. */
const TAG = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?)$/;

export function releaseManifest<T extends { url: string }>(
  manifest: T,
  tag: string,
  prerelease = false,
) {
  const version = TAG.exec(tag)?.[1];
  if (!version) throw new Error(`tag de release inattendu : « ${tag} » (attendu : v1.2.3)`);
  const releases = `${manifest.url}/releases`;
  return {
    ...manifest,
    version,
    // L'adresse que Foundry relit pour installer et mettre à jour. Une release stable donne l'adresse fixe de la dernière
    // stable ; une pré-version, la sienne : « latest » ramènerait qui l'essaie à la stable, plus ancienne.
    manifest: `${releases}/${prerelease ? `download/${tag}` : 'latest/download'}/module.json`,
    // Le zip de cette release : GitHub n'inclut jamais une pré-release dans « latest ».
    download: `${releases}/download/${tag}/module.zip`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [tag = '', file = '', kind = ''] = process.argv.slice(2);
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as { url: string };
  writeFileSync(
    file,
    `${JSON.stringify(releaseManifest(manifest, tag, kind === 'prerelease'), null, 2)}\n`,
  );
}
