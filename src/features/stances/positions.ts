/**
 * Postures de position (#40) : rappel de l'action gratuite de Flame et de Wind, message de Stone. Le MJ actif lit la
 * scène et écrit les messages ; rien n'est interdit ni décompté ici (le bouton du rappel : `encounters.ts`).
 *
 * Un rappel ne part qu'en combat, une fois par personnage et par round (chacun n'y joue qu'un tour, et le système ne
 * désigne pas de tour courant).
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import type { Flurry } from './encounters';
import { enemiesInReach, flurry, stoneGuards, type Piece } from './position-rules';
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
  items: Iterable<{ system?: { equipped?: boolean }; isTraitActive?(trait: string): boolean }>;
  testUserPermission(user: unknown, level: string): boolean;
}

interface SceneToken {
  id: string;
  name: string;
  actorId?: string | null;
  actor: SceneActor | null;
  x: number;
  y: number;
  width: number;
  height: number;
  elevation: number;
  disposition: number;
  hidden: boolean;
}

interface Scene {
  id: string;
  grid: { size: number; distance: number };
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

/** Le jeton tel que les règles le voient ; `null` s'il est caché, sans acteur ou vaincu. */
function piece(token: SceneToken, scene: Scene): Piece | null {
  const { actor } = token;
  const defeated =
    (globalThis as { CONFIG?: { specialStatusEffects?: { DEFEATED?: string } } }).CONFIG
      ?.specialStatusEffects?.DEFEATED ?? 'dead';
  if (token.hidden || !actor || actor.statuses?.has(defeated)) return null;
  const longReach = [...actor.items].some(
    (item) => item.system?.equipped && item.isTraitActive?.('reach'),
  );
  return {
    id: token.id,
    disposition: token.disposition,
    x: token.x / scene.grid.size,
    y: token.y / scene.grid.size,
    z: token.elevation / scene.grid.distance,
    width: token.width,
    height: token.height,
    reach: longReach ? 2 : 1,
    stance: currentStance(actor),
  };
}

/** Les jetons de la scène qui comptent, avec leur vue par les règles. */
function board(scene: Scene): Map<string, { token: SceneToken; piece: Piece }> {
  const entries = new Map<string, { token: SceneToken; piece: Piece }>();
  for (const token of scene.tokens) {
    const seen = piece(token, scene);
    if (seen) entries.set(token.id, { token, piece: seen });
  }
  return entries;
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
      if (!token?.actor || defeated) continue;
      const entries = board(token.parent);
      const self = entries.get(token.id);
      if (!self) continue;
      const others = [...entries.values()]
        .map((entry) => entry.piece)
        .filter((other) => other.id !== token.id);
      const stance = flurry(self.piece, others);
      if (!stance) continue;
      const actor = token.actor;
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
        enemies: enemiesInReach(self.piece, others).map(({ id }) => ({
          id,
          name: entries.get(id)!.token.name,
        })),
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
function attackTargets(message: Message): string[] {
  const card = (
    message.flags?.['cosmere-rpg'] as
      { message?: { type?: string; item?: string; targets?: { uuid: string }[] } } | undefined
  )?.message;
  if (card?.type !== 'action' || !card.item || !card.targets?.length) return [];
  if (message.rolls.length === 0) return [];
  const item = (
    globalThis as unknown as { fromUuidSync(uuid: string): UsedItem | null }
  ).fromUuidSync(card.item);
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
  const entries = board(scene as Scene);
  const attacker = entries.get(attackerId);
  if (!attacker) return false;
  const targets = targetIds.flatMap((id) => entries.get(id)?.piece ?? []);
  const pieces = [...entries.values()].map((entry) => entry.piece);
  return stoneGuards(attacker.piece, targets, pieces).length > 0;
}

/** Le message de Stonestance, au MJ et à l'attaquant ; `counted` : Advanced Encounters décompte le surcoût. */
export async function warnStone(message: Message, counted = false): Promise<void> {
  const targets = attackTargets(message);
  const { scene: sceneId, token: tokenId, actor: actorId } = message.speaker ?? {};
  if (targets.length === 0 || !sceneId) return;
  const scene = (game as unknown as { scenes: { get(id: string): Scene | undefined } }).scenes.get(
    sceneId,
  );
  if (!scene) return;
  const entries = board(scene);
  const all = [...entries.values()];
  const attacker = tokenId
    ? entries.get(tokenId)
    : all.find((entry) => entry.token.actorId === actorId);
  if (!attacker) return;
  const victims = all.filter((entry) => targets.includes(entry.token.actor!.uuid));
  const guards = stoneGuards(
    attacker.piece,
    victims.map((entry) => entry.piece),
    all.map((entry) => entry.piece),
  );
  const nameOf = ({ id }: Piece) => entries.get(id)!.token.name;
  const whisper = [...gmIds(), ...(message.author ? [message.author.id] : [])];
  for (const { guard, victims } of guards) {
    await post(
      counted ? 'stonestanceCounted' : 'stonestance',
      {
        guard: nameOf(guard),
        attacker: attacker.token.name,
        allies: victims.map(nameOf).join(', '),
      },
      entries.get(guard.id)!.token,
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

  const active = () =>
    stancesActive() &&
    game.settings!.get(MODULE_ID, SETTING) &&
    Boolean(game.users!.activeGM?.isSelf);
  const report = (error: unknown) => logFeatureError(SETTING, error);

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Les passages se suivent : deux ne doivent pas envoyer le même rappel. */
  let queue: Promise<void> = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      queue = queue.then(() => (active() ? remind() : undefined)).catch(report);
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
  hooks.on('createChatMessage', (message: Message) => {
    if (active()) warnStone(message, surchargeCounted()).catch(report);
  });
}
