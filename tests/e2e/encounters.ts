// Advanced Encounters pour le banc : la dernière release du fork de Duncan-Idaho, téléchargée dans un cache, somme
// SHA-256 vérifiée contre celle que GitHub publie pour le zip. `E2E_ENCOUNTERS_MODULE` la remplace : un dossier
// (fork construit à essayer) ou `upstream` (l'amont, que l'atelier installe seul, sans l'API des actions réservées).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = 'Duncan-Idaho/cosmere-advanced-encounters';
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
const CACHE = path.join(
  process.env.LOCALAPPDATA ?? tmpdir(),
  'foundry-atelier',
  'cac-e2e-cache',
  'cosmere-advanced-encounters',
);

interface Release {
  tag_name: string;
  assets: { name: string; digest?: string; browser_download_url: string }[];
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { headers: { 'User-Agent': 'cosmere-advanced-cards-e2e' } });
  if (!response.ok) throw new Error(`${url} : ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** Dossier du module à lier à la place de l'amont, ou undefined pour jouer avec l'amont. */
export async function encountersModule(): Promise<string | undefined> {
  const given = process.env.E2E_ENCOUNTERS_MODULE;
  if (given === 'upstream') return undefined;
  if (given) return given;

  const release = JSON.parse(
    (await download(`https://api.github.com/repos/${REPO}/releases/latest`)).toString('utf8'),
  ) as Release;
  const target = path.join(CACHE, release.tag_name);
  if (existsSync(path.join(target, 'module.json'))) return target;

  const asset = release.assets.find((item) => item.name.endsWith('.zip'));
  const expected = asset?.digest?.match(/^sha256:([0-9a-f]{64})$/)?.[1];
  if (!asset || !expected) {
    throw new Error(`${REPO} ${release.tag_name} : zip ou somme SHA-256 absents de la release`);
  }
  const zip = await download(asset.browser_download_url);
  const actual = createHash('sha256').update(zip).digest('hex');
  if (actual !== expected) {
    throw new Error(`${asset.name} : somme ${actual}, attendue ${expected}`);
  }
  mkdirSync(CACHE, { recursive: true });
  const part = `${target}.part`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(part, { recursive: true });
  const file = path.join(CACHE, `${release.tag_name}.zip`);
  writeFileSync(file, zip);
  execFileSync(TAR, ['-xf', file, '-C', part]);
  rmSync(file);
  if (!existsSync(path.join(part, 'module.json'))) {
    throw new Error(`${asset.name} : pas de module.json à la racine du zip`);
  }
  const { version } = JSON.parse(readFileSync(path.join(part, 'module.json'), 'utf8')) as {
    version: string;
  };
  console.log(`Advanced Encounters : fork ${version} (${release.tag_name}), somme vérifiée.`);
  renameSync(part, target);
  return target;
}
