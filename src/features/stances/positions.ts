/**
 * Postures de position (#40) : rappel de l'action gratuite de Flame et de Wind, message de Stone. Le rappel
 * de Flame et de Wind est un automatisme (il dépend de tous les jetons, à chaque mouvement et à chaque round) : le MJ actif
 * l'écrit. Celui de Stone suit un geste : l'écrit qui attaque, avec ou sans MJ (#137). Rien n'est interdit ni décompté ici
 * (le bouton du rappel : `encounters.ts`). Les
 * distances sont celles du socle ; la portée réelle et le terrain peuvent les démentir, les messages disent « semble ».
 *
 * Un rappel ne part qu'en combat, une fois par personnage et par round (chacun n'y joue qu'un tour, et le système ne
 * désigne pas de tour courant).
 */
import { ces } from '../../ces';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import type { Flurry } from './encounters';
import { currentStance, type StanceActor } from './stance';

const SETTING = 'stancesPositions';
/** Les mouvements d'un même geste arrivent en rafale. */
const DELAY = 200;

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.stancesPositions': boolean;
  }
}

interface SceneActor extends StanceActor {
  name: string;
  statuses?: Set<string>;
  testUserPermission(user: unknown, level: string): boolean;
}

interface SceneToken {
  id: string;
  uuid: string;
  name: string;
  actorId?: string | null;
  actor: SceneActor | null;
  disposition: number;
  hidden: boolean;
}

interface Scene {
  id: string;
  tokens: Iterable<SceneToken>;
}

interface Combat {
  id: string;
  active: boolean;
  started: boolean;
  round: number;
  combatants: Iterable<{ token: (SceneToken & { parent: Scene }) | null; defeated?: boolean }>;
}

interface Message {
  author?: { id: string } | null;
  speaker?: { scene?: string | null; token?: string | null; actor?: string | null };
  rolls: unknown[];
  flags?: Record<string, unknown>;
}

interface User {
  id: string;
  isGM: boolean;
}

const list = <T>(collection: unknown) => [...(collection as Iterable<T>)];

export type FlurryStance = 'flamestance' | 'windstance';
const STONE = 'stonestance';

/** Un jeton que les règles voient : ni caché, ni sans acteur, ni vaincu. */
type Fighter = SceneToken & { actor: SceneActor };

function isFighter(token: SceneToken): token is Fighter {
  const defeated =
    (globalThis as { CONFIG?: { specialStatusEffects?: { DEFEATED?: string } } }).CONFIG
      ?.specialStatusEffects?.DEFEATED ?? 'dead';
  return !token.hidden && !!token.actor && !token.actor.statuses?.has(defeated);
}

/** L'allonge du personnage avec ce qu'il tient. */
const reachOf = ({ actor }: Fighter) => ces().positions.reach(actor);

const enemiesInReach = (token: Fighter) => ces().positions.enemiesWithin(token, reachOf(token));

/**
 * La posture du personnage semble-t-elle lui donner son action gratuite ? Flame : un seul ennemi à portée, et aucun
 * allié à portée de cet ennemi ni du personnage. Wind : au moins deux ennemis à portée. Rend ces ennemis.
 */
function flurry(self: Fighter, scene: Scene): { stance: FlurryStance; enemies: Fighter[] } | null {
  const stance = currentStance(self.actor);
  if (stance !== 'flamestance' && stance !== 'windstance') return null;
  const uuids = enemiesInReach(self);
  const enemies = [...scene.tokens].filter(isFighter).filter(({ uuid }) => uuids.includes(uuid));
  if (stance === 'windstance') return enemies.length >= 2 ? { stance, enemies } : null;
  if (enemies.length !== 1) return null;
  // Les ennemis de l'ennemi sont les alliés du personnage, et lui-même.
  const allies = [
    ...ces().positions.alliesWithin(self, reachOf(self)),
    ...enemiesInReach(enemies[0]!),
  ].filter((uuid) => uuid !== self.uuid);
  return allies.length ? null : { stance, enemies };
}

const areAllies = (a: SceneToken, b: SceneToken) =>
  a.id !== b.id && a.disposition === b.disposition && Math.abs(a.disposition) === 1;

interface StoneGuard {
  guard: Fighter;
  /** Les alliés attaqués qui ne sont pas eux-mêmes en Stonestance. */
  victims: Fighter[];
}

/** Les personnages en Stonestance dont la posture pèse sur cette attaque. */
function stoneGuards(attacker: Fighter, targets: Fighter[], fighters: Fighter[]): StoneGuard[] {
  const inStone = (token: Fighter) => currentStance(token.actor) === STONE;
  return fighters
    .filter((guard) => inStone(guard) && enemiesInReach(guard).includes(attacker.uuid))
    .map((guard) => ({
      guard,
      victims: targets.filter((target) => areAllies(guard, target) && !inStone(target)),
    }))
    .filter(({ victims }) => victims.length > 0);
}

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

async function post(
  key: string,
  data: Record<string, string>,
  token: SceneToken,
  whisper: string[],
  flags: object,
): Promise<void> {
  const escaped = Object.fromEntries(
    Object.entries(data).map(([name, value]) => [name, escape(value)]),
  );
  await (
    globalThis as unknown as { ChatMessage: { create(data: object): Promise<unknown> } }
  ).ChatMessage.create({
    content: `<p>${game.i18n!.format(`${MODULE_ID}.stances.positions.${key}`, escaped)}</p>`,
    speaker: { alias: token.name },
    whisper: [...new Set(whisper)],
    flags: { [MODULE_ID]: flags },
  });
}

const users = () => list<User>(game.users);
const gmIds = () =>
  users()
    .filter((user) => user.isGM)
    .map((user) => user.id);

/** Les rappels déjà partis, retrouvés aussi dans le journal après un rechargement du MJ. */
const reminded = new Set<string>();

function alreadyReminded(key: string): boolean {
  return (
    reminded.has(key) ||
    list<Message>((game as unknown as { messages: unknown }).messages ?? []).some(
      (message) =>
        (message.flags?.[MODULE_ID] as { reminder?: string } | undefined)?.reminder === key,
    )
  );
}

/** Un rappel pour chaque combattant en Flame ou Wind dont la position le mérite, une fois par round. */
export async function remind(): Promise<void> {
  const combats = list<Combat>((game as unknown as { combats: unknown }).combats).filter(
    (combat) => combat.active && combat.started,
  );
  for (const combat of combats) {
    for (const { token, defeated } of combat.combatants) {
      if (!token || defeated || !isFighter(token)) continue;
      const found = flurry(token, token.parent);
      if (!found) continue;
      const { stance, enemies } = found;
      const { actor } = token;
      const key = `${combat.id}:${combat.round}:${actor.uuid}`;
      if (alreadyReminded(key)) continue;
      reminded.add(key);
      const whisper = users()
        .filter((user) => user.isGM || actor.testUserPermission(user, 'OWNER'))
        .map((user) => user.id);
      // Gardé pour le bouton de l'action réservée (`encounters.ts`).
      const data: Flurry = {
        stance,
        combat: combat.id,
        round: combat.round,
        token: token.id,
        enemies: enemies.map(({ id, name }) => ({ id, name })),
      };
      await post(stance, { name: token.name }, token, whisper, { reminder: key, flurry: data });
    }
  }
}

/** Ce qu'on lit de l'objet d'une carte d'action du système (`item.ts:1451` du système 3.1.2). */
interface UsedItem {
  system?: {
    activation?: { cost?: { type?: string } };
    damage?: { formula?: string | null; type?: string | null };
  };
}

const isAttack = (item: UsedItem | null) =>
  Boolean(item?.system?.damage?.formula) && item?.system?.damage?.type !== 'heal';

/** Une attaque : une carte d'action avec un jet, dont l'objet fait des dégâts (pas un soin). */
async function attackTargets(message: Message): Promise<string[]> {
  const card = (
    message.flags?.['cosmere-rpg'] as
      { message?: { type?: string; item?: string; targets?: { uuid: string }[] } } | undefined
  )?.message;
  if (card?.type !== 'action' || !card.item || !card.targets?.length) return [];
  if (message.rolls.length === 0) return [];
  // En asynchrone : l'action peut être rangée dans un objet d'un paquet.
  const item = await (
    globalThis as unknown as { fromUuid(uuid: string): Promise<UsedItem | null> }
  ).fromUuid(card.item);
  if (!isAttack(item)) return [];
  // Le surcoût ne pèse que sur des actions : une réaction n'est pas concernée.
  const cost = item?.system?.activation?.cost?.type;
  if (cost && cost !== 'act') return [];
  return card.targets.map((target) => target.uuid);
}

/**
 * Cette attaque du jeton `attackerId` contre `targetIds` doit-elle une action de plus à une Stonestance ? Lu chez qui
 * attaque, avant le jet : ses cibles disent qui est visé.
 */
export function owesStone(
  scene: unknown,
  attackerId: string,
  targetIds: readonly string[],
  item: unknown,
): boolean {
  if (!isAttack(item as UsedItem) || targetIds.length === 0) return false;
  const fighters = [...(scene as Scene).tokens].filter(isFighter);
  const attacker = fighters.find(({ id }) => id === attackerId);
  if (!attacker) return false;
  const targets = fighters.filter(({ id }) => targetIds.includes(id));
  return stoneGuards(attacker, targets, fighters).length > 0;
}

/** Le message de Stonestance, au MJ et à l'attaquant ; `counted` : Advanced Encounters décompte le surcoût. */
export async function warnStone(message: Message, counted = false): Promise<void> {
  const targets = await attackTargets(message);
  const { scene: sceneId, token: tokenId, actor: actorId } = message.speaker ?? {};
  if (targets.length === 0 || !sceneId) return;
  const scene = (game as unknown as { scenes: { get(id: string): Scene | undefined } }).scenes.get(
    sceneId,
  );
  if (!scene) return;
  const fighters = [...scene.tokens].filter(isFighter);
  const attacker = fighters.find((token) =>
    tokenId ? token.id === tokenId : token.actorId === actorId,
  );
  if (!attacker) return;
  const victims = fighters.filter(({ actor }) => targets.includes(actor.uuid));
  const guards = stoneGuards(attacker, victims, fighters);
  const whisper = [...gmIds(), ...(message.author ? [message.author.id] : [])];
  for (const { guard, victims } of guards) {
    await post(
      counted ? 'stonestanceCounted' : 'stonestance',
      {
        guard: guard.name,
        attacker: attacker.name,
        allies: victims.map(({ name }) => name).join(', '),
      },
      guard,
      whisper,
      { stone: guard.id },
    );
  }
}

/** Le réglage et les écoutes. `stancesActive` est le réglage général des postures. */
export function registerPositions(
  stancesActive: () => boolean,
  surchargeCounted: () => boolean = () => false,
): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });

  const active = () => stancesActive() && game.settings!.get(MODULE_ID, SETTING);
  const report = (error: unknown) => logFeatureError(SETTING, error);

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Les passages se suivent : deux ne doivent pas envoyer le même rappel. */
  let queue: Promise<void> = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      queue = queue
        .then(() => (active() && game.users!.activeGM?.isSelf ? remind() : undefined))
        .catch(report);
    }, DELAY);
  };

  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };
  // Déplacement, changement de posture, arrivée ou départ d'un jeton, début de combat ou de round.
  for (const name of [
    'updateToken',
    'createToken',
    'deleteToken',
    'updateActor',
    'createCombatant',
    'updateCombat',
  ]) {
    hooks.on(name, schedule);
  }
  hooks.on('createChatMessage', (message: Message, _options: object, userId: string) => {
    if (active() && userId === game.user!.id) warnStone(message, surchargeCounted()).catch(report);
  });
}
