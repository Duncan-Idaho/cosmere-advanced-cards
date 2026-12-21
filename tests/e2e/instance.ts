// Instance Foundry jetable de l'atelier (scripts/instance.ps1, extrait d'origin/main) : lancement et arrêt par pid.
// Ses données restent dans %LOCALAPPDATA%\foundry-atelier, jamais dans le profil Foundry de l'humain.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encountersModule } from './encounters';
import { instanceName } from './instance-name';

const ATELIER =
  process.env.FOUNDRY_ATELIER ?? 'C:\\Users\\edoua\\gw\\projects\\foundry-atelier\\repo';
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

export const INSTANCE_NAME = instanceName(process.cwd());

export interface Instance {
  url: string;
  /** Arrête le serveur par son pid ; l'instance reste sur le disque pour le débogage. */
  stop(): void;
}

/** Extrait scripts/ et references.json de l'atelier dans un dossier temporaire neuf. */
function extractAtelier(): string {
  try {
    execFileSync('git', ['-C', ATELIER, 'fetch', 'origin'], { stdio: 'pipe', timeout: 60_000 });
  } catch {
    console.warn("Atelier : fetch impossible, origin/main tel qu'il est (peut-être en retard).");
  }
  const target = mkdtempSync(path.join(tmpdir(), 'foundry-atelier-'));
  const archive = path.join(target, 'atelier.tar');
  const content = ['origin/main', 'references.json', 'scripts'];
  execFileSync('git', ['-C', ATELIER, 'archive', '--format=tar', '-o', archive, ...content]);
  execFileSync(TAR, ['-xf', archive, '-C', target]);
  return target;
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

function runInstanceScript(atelier: string, args: string): void {
  const script = path.join(atelier, 'scripts', 'instance.ps1');
  // -Command et non -File : -File ne sait pas passer un tableau à -Module.
  const command = `$ErrorActionPreference = 'Stop'; & ${quote(script)} ${args}`;
  execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', command], {
    stdio: 'inherit',
    timeout: 600_000,
  });
}

/** Repart d'une instance neuve, lie le module et démarre Foundry sur un port libre de 127.0.0.1. */
export async function startInstance(moduleDir: string): Promise<Instance> {
  // Avant tout lancement : un téléchargement qui échoue n'a rien à arrêter.
  const encounters = await encountersModule();
  const atelier = extractAtelier();
  const name = `-Nom ${quote(INSTANCE_NAME)}`;
  const stop = () => {
    try {
      runInstanceScript(atelier, `arreter ${name}`);
    } finally {
      rmSync(atelier, { recursive: true, force: true });
    }
  };

  try {
    runInstanceScript(atelier, `supprimer ${name}`);
    // La licence signée de l'atelier suffit ; le fichier de secrets ne sert qu'à la première activation.
    const secretsFile = process.env.FOUNDRY_SECRETS_FILE;
    const secrets = secretsFile ? ` -Secrets ${quote(path.resolve(secretsFile))}` : '';
    // Le fork d'Advanced Encounters (sa dernière release, voir encounters.ts) prend la place de l'amont.
    const extra = encounters;
    // Le module d'essai de l'API reste désactivé hors de son essai.
    // Le Stormlight Handbook (sous licence, hors du dépôt) : désactivé hors de son essai.
    const handbook = process.env.E2E_HANDBOOK_MODULE;
    const modules = [moduleDir, 'tests/e2e/test-module', extra, handbook]
      .filter((dir): dir is string => !!dir)
      .map((dir) => quote(path.resolve(dir)))
      .join(',');
    const launch = `lancer ${name} -Module ${modules}${secrets}`;
    // Le script choisit un port libre avant de démarrer : une autre instance qui démarre en même temps peut le
    // prendre entre-temps. On réessaie.
    for (let attempt = 1; ; attempt += 1) {
      try {
        runInstanceScript(atelier, launch);
        break;
      } catch (error) {
        if (attempt === 3) throw error;
        console.warn(`Instance : lancement échoué (essai ${attempt} sur 3), nouvel essai.`);
      }
    }

    const record = path.join(
      process.env.LOCALAPPDATA!,
      'foundry-atelier',
      'instances',
      INSTANCE_NAME,
      'instance.json',
    );
    const { port } = JSON.parse(readFileSync(record, 'utf8')) as { port: number };
    return { url: `http://127.0.0.1:${port}`, stop };
  } catch (error) {
    stop();
    throw error;
  }
}
