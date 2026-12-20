/**
 * Le jet de blessure d'une Shardblade : la table de durée du Stormlight Handbook, sans la déflexion de la cible.
 * Le jet produit la carte de blessure du système (`rollInjury`, `documents/actor.ts`, 3.1.2) : sa flèche « Apply
 * Injury » et le jet d'effet de `injury-effect` suivent comme d'habitude.
 *
 * Les résultats de la table du Handbook n'ont pas les données `injury-data` que lit la carte du système : le type de
 * chacun se déduit de son rang dans la table (le plus bas est la mort, le plus haut la plaie, l'autre la blessure
 * permanente), et ses autres données (la formule de la durée) viennent du résultat du même type dans la table du
 * système. Rien de la table du livre n'est recopié.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';

export const HANDBOOK_ID = 'cosmere-rpg-stormlight-handbook';
export const TABLE_UUID = `Compendium.${HANDBOOK_ID}.roll-tables.RollTable.WJmrUFiIpA8iM4kZ`;
const SYSTEM_ID = 'cosmere-rpg';

export interface InjuryActor {
  system: { injuryRollBonus?: number; injuries: { value: number } };
}

interface Result {
  range: [number, number];
  flags: Record<string, { 'injury-data'?: InjuryData } | undefined>;
  toObject(): { flags: Record<string, unknown> } & Record<string, unknown>;
}

interface InjuryData {
  type: string;
  durationFormula?: string;
}

interface Table {
  results: Iterable<Result>;
  draw(options: { roll: Roll; displayChat: false }): Promise<{ roll: Roll; results: Result[] }>;
}

const text = (key: string) => game.i18n!.localize(`${MODULE_ID}.shardbladeInjury.${key}`);

/** Le Handbook est actif : sa table est là. */
export const handbookActive = (): boolean =>
  !!(game as unknown as { modules?: Map<string, { active: boolean }> }).modules?.get(HANDBOOK_ID)
    ?.active;

const hook = (name: string) => `${SYSTEM_ID}.${name}`;
const hooks = () =>
  Hooks as unknown as {
    call(name: string, ...args: unknown[]): boolean;
    callAll(name: string, ...args: unknown[]): void;
  };

/** Le type de chaque résultat, d'après son rang dans la table (du plus bas au plus haut). */
function typeOf(result: Result, results: Result[]): string {
  const ranked = [...results].sort((a, b) => a.range[0] - b.range[0]);
  if (result === ranked[0]) return 'death';
  return result === ranked.at(-1) ? 'flesh_wound' : 'permanent_injury';
}

class MissingTable extends Error {}

/** Lance le jet. Un échec est dit à l'écran puis relancé : la carte à 0 santé rend alors son bouton. */
export async function rollShardbladeInjury(actor: object): Promise<void> {
  try {
    await roll(actor);
  } catch (error) {
    ui.notifications!.warn(text(error instanceof MissingTable ? 'noTable' : 'failed'));
    throw error;
  }
}

async function roll(actor: object): Promise<void> {
  const { system } = actor as InjuryActor;
  const table = (await fromUuid(TABLE_UUID as never)) as unknown as Table | null;
  const systemTable = (await fromUuid(
    (CONFIG as unknown as { COSMERE: { injury: { durationTable: string } } }).COSMERE.injury
      .durationTable as never,
  )) as unknown as Table | null;
  const results = [...(table?.results ?? [])];
  if (!table || !systemTable || results.length !== 3) throw new MissingTable();

  // La formule du système, sans la déflexion.
  const injuryRoll = new foundry.dice.Roll(
    ['1d20', system.injuryRollBonus ?? 0, system.injuries.value * -5].join(' + '),
  );
  if (hooks().call(hook('preInjuryTypeRoll'), injuryRoll, actor) === false) return;
  const draw = await table.draw({ roll: injuryRoll, displayChat: false });
  const result = draw.results[0]!;
  hooks().callAll(hook('injuryTypeRoll'), injuryRoll, result, actor);

  const type = typeOf(result, results);
  const data = [...systemTable.results]
    .map((entry) => entry.flags[SYSTEM_ID]?.['injury-data'])
    .find((entry) => entry?.type === type);
  if (!data) throw new MissingTable();
  const details = result.toObject();
  details.flags = { ...details.flags, [SYSTEM_ID]: { 'injury-data': data } };

  const rolls: Roll[] = [];
  if (data.durationFormula) {
    const duration = new foundry.dice.Roll(data.durationFormula);
    if (hooks().call(hook('preInjuryDurationRoll'), duration, actor) === false) return;
    await duration.evaluate();
    rolls.push(duration);
    hooks().callAll(hook('injuryDurationRoll'), duration, actor, {});
  }

  await ChatMessage.create({
    author: game.user!.id,
    speaker: ChatMessage.getSpeaker({ actor: actor as Actor }),
    flags: {
      [SYSTEM_ID]: { message: { type: 'injury' }, injury: { details, roll: draw.roll } },
    },
    rolls,
  } as never);
}

/** Pour le bouton de la fiche : l'échec est déjà dit à l'écran, il reste à le journaliser. */
export function rollOrLog(actor: object): Promise<void> {
  return rollShardbladeInjury(actor).catch((error: unknown) => {
    logFeatureError('shardbladeInjury', error);
  });
}
