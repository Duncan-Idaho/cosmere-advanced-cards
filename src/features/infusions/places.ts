/** Où une infusion peut aller : les personnes et les objets à proposer, et ce que désigne un choix. */
import { actorFromUuid, type CardActor } from '../../cards';
import type { Infusion, InfusionRule, InfusionTarget } from '../../ces';
import { MODULE_ID } from '../../constants';

/** `into` du socle, tel qu'une carte le garde : des UUID, jamais un document. */
export type Place =
  | string
  | { location: string }
  | { create: { name: string; on: string } }
  /** Un jeton que le socle créera : l'auteur l'a déjà composé et placé. */
  | { token: { name: string } };

export interface Choice {
  into: Place;
  /** Les cibles en plus. */
  more: string[];
}

interface Item {
  uuid: string;
  name: string;
  type: string;
  documentName?: string;
  actor?: InfusedActor | null;
}

export interface InfusedActor extends CardActor {
  hasPlayerOwner?: boolean;
  documentName?: string;
  items?: Iterable<Item>;
  system?: { resources?: { inv?: { value: number; max: number | { value: number } } } };
}

export const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.infusions.${key}`, data);

/** Le personnage du MJ : ni son nom ni ses points ne se disent aux joueurs. */
export const isSecret = ({ type, hasPlayerOwner }: InfusedActor) =>
  type === 'adversary' || hasPlayerOwner === false;

/** Un personnage ou un objet ; `null` : disparu. */
const documentAt = (uuid: string) =>
  (
    globalThis as unknown as {
      fromUuidSync(uuid: string, options: object): (InfusedActor & Item) | null;
    }
  ).fromUuidSync(uuid, { strict: false });

const itemAt = (uuid: string): Item | null => {
  const found = documentAt(uuid);
  return found?.documentName === 'Item' ? found : null;
};

/** Le personnage que la pose écrirait : c'est lui qui dit qui peut l'accepter. */
export function hostOf(into: Place, author: InfusedActor): InfusedActor | null {
  if (into === 'self') return author;
  if (typeof into === 'object') {
    // Un lieu, ou un jeton à créer : seul l'auteur est en cause.
    return 'create' in into ? actorFromUuid<InfusedActor>(into.create.on) : author;
  }
  const item = itemAt(into);
  return item ? (item.actor ?? null) : actorFromUuid<InfusedActor>(into);
}

export function kindOf(into: Place, author: InfusedActor): InfusionTarget {
  if (typeof into === 'object') {
    if ('token' in into) return 'character';
    return 'location' in into ? 'location' : 'item';
  }
  if (into === 'self' || into === author.uuid) return 'self';
  return itemAt(into) ? 'item' : 'character';
}

const onPerson = (item: string, name: string | undefined) =>
  name ? text('on', { item, name }) : item;

export function nameOf(into: Place, author: InfusedActor): string {
  if (typeof into === 'object' && 'location' in into) return into.location;
  if (typeof into === 'object' && 'token' in into) return into.token.name;
  const host = hostOf(into, author)?.name;
  if (typeof into === 'object') return onPerson(into.create.name, host);
  const item = itemAt(into);
  return item ? onPerson(item.name, host) : (host ?? '');
}

/** Ce qu'une infusion posée occupe. */
export function carrierName({ location, carrier }: Infusion): string {
  if (location) return location;
  return carrier.type === 'item'
    ? onPerson(carrier.name, itemAt(carrier.uuid)?.actor?.name)
    : carrier.name;
}

export const carrierActor = ({ carrier }: Infusion): InfusedActor | null =>
  carrier.type === 'item'
    ? (itemAt(carrier.uuid)?.actor ?? null)
    : actorFromUuid<InfusedActor>(carrier.uuid);

/** Ce qui se tient ou se porte ; ni talent, ni action, ni blessure. */
const PHYSICAL = ['weapon', 'armor', 'equipment', 'loot'];

export const ITSELF = 'itself';
export const NAMED = 'named';
export const LOCATION = 'location';

export interface Person {
  uuid: string;
  name: string;
  /** `ITSELF`, `NAMED`, ou l'UUID d'un objet. */
  places: { value: string; label: string }[];
}

export interface Search {
  author: InfusedActor;
  rule: Pick<InfusionRule, 'into'>;
  /** Les personnages visés à l'usage : proposés en premier. */
  targets: readonly string[];
  /** L'infusion est déjà posée : une infusion à points ne se met pas sur soi. */
  moving?: boolean;
}

const placed = () =>
  (canvas?.tokens?.placeables ?? []).flatMap(
    ({ actor }) => (actor as unknown as InfusedActor | null) ?? [],
  );

/**
 * Les personnes à proposer. L'auteur : les personnages visés, lui-même et ses autres personnages ; le MJ, tous ceux de la
 * scène ; le propriétaire de la cible, seulement les siens.
 */
export function peopleFor({ author, rule, targets, moving }: Search): Person[] {
  const { into } = rule;
  const aimed = targets.flatMap((uuid) => actorFromUuid<InfusedActor>(uuid) ?? []);
  const known = [...aimed, author, ...placed().filter(({ isOwner }) => isOwner)];
  const allowed = author.isOwner ? known : known.filter(({ isOwner }) => isOwner);
  const people = new Map<string, Person>();
  for (const actor of allowed) {
    if (people.has(actor.uuid)) continue;
    const self = actor.uuid === author.uuid;
    const places: Person['places'] = [];
    if (self ? into.includes('self') && !moving : into.includes('character')) {
      places.push({ value: ITSELF, label: text('ask.itself') });
    }
    if (into.includes('item')) {
      // L'inventaire d'un autre ne se montre pas : un nom à écrire.
      const items = actor.isOwner ? [...(actor.items ?? [])] : [];
      const physical = items
        .filter(({ type }) => PHYSICAL.includes(type))
        .sort((a, b) => a.name.localeCompare(b.name));
      places.push(...physical.map(({ uuid, name }) => ({ value: uuid, label: name })));
      places.push({ value: NAMED, label: text('ask.named') });
    }
    if (places.length) people.set(actor.uuid, { uuid: actor.uuid, name: actor.name, places });
  }
  // Un lieu vit sur l'auteur : seul qui le possède peut l'accepter.
  if (into.includes('location') && author.isOwner) {
    people.set(LOCATION, { uuid: LOCATION, name: text('ask.location'), places: [] });
  }
  return [...people.values()];
}

/** La saisie de la fenêtre. */
export interface Entry {
  person: string;
  place: string;
  name: string;
}

/** Ce que la fenêtre montre d'abord : le choix déjà fait, sinon la première personne. */
export function entryOf(
  into: Place | undefined,
  author: InfusedActor,
  people: readonly Person[],
): Entry {
  const first = {
    person: people[0]?.uuid ?? '',
    place: people[0]?.places[0]?.value ?? '',
    name: '',
  };
  if (into === undefined) return first;
  if (typeof into === 'object' && 'location' in into) {
    return people.some(({ uuid }) => uuid === LOCATION)
      ? { person: LOCATION, place: '', name: into.location }
      : first;
  }
  const uuid = hostOf(into, author)?.uuid;
  const person = people.find((one) => one.uuid === uuid);
  if (!person) return first;
  const created = typeof into === 'object' && 'create' in into ? into.create : null;
  const wanted = created ? NAMED : kindOf(into, author) === 'item' ? (into as string) : ITSELF;
  const place = person.places.find(({ value }) => value === wanted) ?? person.places[0]!;
  return {
    person: person.uuid,
    place: place.value,
    name: created?.name ?? '',
  };
}

/** `null` : il manque le nom de l'objet ou du lieu. */
export function choiceOf(
  { person, place, name }: Entry,
  author: InfusedActor,
  targets: readonly string[],
): Choice | null {
  const written = name.trim();
  if (person === LOCATION) return written ? { into: { location: written }, more: [] } : null;
  if (place === NAMED) {
    return written ? { into: { create: { name: written, on: person } }, more: [] } : null;
  }
  if (place !== ITSELF) return { into: place, more: [] };
  if (person === author.uuid) return { into: 'self', more: [] };
  // Les autres personnages visés suivent, si l'action les accepte : le socle en juge.
  const more = targets.includes(person)
    ? targets.filter((uuid) => uuid !== person && uuid !== author.uuid)
    : [];
  return { into: person, more };
}
