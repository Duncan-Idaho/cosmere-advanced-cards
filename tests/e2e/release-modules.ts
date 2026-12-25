// Les modules de Duncan-Idaho dont celui-ci dépend, pour le banc : leur dernière release, téléchargée dans un cache, somme
// SHA-256 vérifiée contre celle que GitHub publie pour le zip. Une variable la remplace par un dossier (module construit à
// essayer) ou le tag d'une autre release : `E2E_SYSTEM_MODULE` pour le socle, `E2E_ENCOUNTERS_MODULE` pour Advanced Encounters, qui accepte aussi
// `upstream` (l'amont, celui de l'instance, sans l'API des actions réservées).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { ENCOUNTERS, SYSTEM } from './world';

const OWNER = 'Duncan-Idaho';
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
/** Ignoré par Git. */
const CACHE = path.resolve('.cache');

export interface LinkedModule {
  id: string;
  folder: string;
  version: string;
}

interface Release {
  tag_name: string;
  assets: { name: string; digest?: string; browser_download_url: string }[];
}

const versionOf = (folder: string) =>
  (JSON.parse(readFileSync(path.join(folder, 'module.json'), 'utf8')) as { version: string })
    .version;

const linked = (id: string, folder: string): LinkedModule => ({
  id,
  folder,
  version: versionOf(folder),
});

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { headers: { 'User-Agent': 'cosmere-advanced-cards-e2e' } });
  if (!response.ok) throw new Error(`${url} : ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function releaseOf(id: string, tag?: string): Promise<LinkedModule> {
  const repo = `${OWNER}/${id}`;
  const release = JSON.parse(
    (
      await download(
        `https://api.github.com/repos/${repo}/releases/${tag ? `tags/${tag}` : 'latest'}`,
      )
    ).toString('utf8'),
  ) as Release;
  const cache = path.join(CACHE, id);
  const target = path.join(cache, release.tag_name);
  if (existsSync(path.join(target, 'module.json'))) return linked(id, target);

  const asset = release.assets.find((item) => item.name.endsWith('.zip'));
  const expected = asset?.digest?.match(/^sha256:([0-9a-f]{64})$/)?.[1];
  if (!asset || !expected) {
    throw new Error(`${repo} ${release.tag_name} : zip ou somme SHA-256 absents de la release`);
  }
  const zip = await download(asset.browser_download_url);
  const actual = createHash('sha256').update(zip).digest('hex');
  if (actual !== expected) {
    throw new Error(`${asset.name} : somme ${actual}, attendue ${expected}`);
  }
  mkdirSync(cache, { recursive: true });
  const part = `${target}.part`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(part, { recursive: true });
  const file = path.join(cache, `${release.tag_name}.zip`);
  writeFileSync(file, zip);
  execFileSync(TAR, ['-xf', file, '-C', part]);
  rmSync(file);
  if (!existsSync(path.join(part, 'module.json'))) {
    throw new Error(`${asset.name} : pas de module.json à la racine du zip`);
  }
  renameSync(part, target);
  const module = linked(id, target);
  console.log(`${id} ${module.version} (${release.tag_name}), somme vérifiée.`);
  return module;
}

/** Une copie propre à ce lancement : Foundry verrouille et modifie les compendiums, que deux bancs se disputeraient. */
const RUN = path.join(CACHE, `banc-${process.pid}`);

function copied({ id, folder }: LinkedModule): LinkedModule {
  const copy = path.join(RUN, id);
  cpSync(folder, copy, { recursive: true });
  return linked(id, copy);
}

export const removeCopies = () => rmSync(RUN, { recursive: true, force: true });

/** Les modules à lier à la place de ceux de l'instance. */
export async function releaseModules(): Promise<LinkedModule[]> {
  const choose = async (id: string, given: string | undefined): Promise<LinkedModule[]> => {
    if (given === 'upstream') return [];
    if (given && existsSync(given)) return [linked(id, path.resolve(given))];
    return [await releaseOf(id, given)];
  };
  const { E2E_SYSTEM_MODULE, E2E_ENCOUNTERS_MODULE } = process.env;
  return [
    ...(await choose(SYSTEM, E2E_SYSTEM_MODULE)),
    ...(await choose(ENCOUNTERS, E2E_ENCOUNTERS_MODULE)),
  ].map(copied);
}
