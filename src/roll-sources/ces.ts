/**
 * Ce que le socle dit d'un jet (`rolls.resolve`), en sources de ce module. On part de chacune de ses entrées, jamais de
 * son résultat net : elles se combinent ici, une seule fois, avec celles des autres modules et les clics du joueur.
 */
import { ces, type ResolvedRoll } from '../ces';
import { MODULE_ID } from '../constants';
import type { RollContext, RollingActor, RollSource } from './rolls';

type Entry = ResolvedRoll['modifiers'][number];

/** Une entrée, avec les cibles qui la donnent : le socle la répète pour chacune. */
interface Group {
  entry: Entry;
  targets: string[];
}

interface TargetToken {
  name: string;
  document: { uuid: string; name: string };
}

const message = (key: string) => `${MODULE_ID}.rolls.notes.${key}`;

/** Ce que change la posture, et non un état ou un autre effet. */
export const isStance = ({ id }: { id: string }) => id.startsWith('stance:');

const userTargets = () =>
  [...((game.user?.targets ?? []) as unknown as Iterable<Partial<TargetToken>>)].filter(
    (token): token is TargetToken => !!token.document?.uuid,
  );

/**
 * Le nom de l'état sans sa valeur, que la ligne dit déjà : « Exhausted (-2) » depuis le socle 1.6.0, « Exhausted [-2] »
 * avant. Le nom de l'objet qui le porte, entre parenthèses lui aussi, reste.
 */
const nameOf = ({ label, status }: Entry['source']) =>
  (status && label.replace(/\s*[([][+−-]?\d[^)\]]*[)\]]/, '')) || label;

function groups(entries: Entry[], targets: TargetToken[]): Group[] {
  const found = new Map<string, Group>();
  for (const entry of entries) {
    const { source, kind, value, die, target } = entry;
    const key = target
      ? JSON.stringify([source.status ?? source.label, kind, value, die])
      : `own:${entry.id}`;
    const group = found.get(key) ?? { entry, targets: [] };
    found.set(key, group);
    const token = targets.find(({ document }) => document.uuid === target);
    if (token) group.targets.push(token.document.name);
  }
  return [...found.values()];
}

/** Une cible Braced : son désavantage se retire si l'attaque ne vient pas de l'autre côté du couvert. */
function bracedSource({ entry, targets }: Group): RollSource {
  const name = nameOf(entry.source);
  if (entry.outcome !== 'partial') {
    return { name, mode: 'disadvantage', message: message('braced') };
  }
  // Décision de l'humain (#137) : une seule cible Braced pénalise toute l'attaque ; le MJ lit le premier dé pour les
  // autres. Le socle la compte dans son résultat net depuis 1.6.0, que ce module ne lit pas ; avant, ou pour un Braced
  // posé avant, il ne la compte pas.
  return {
    name,
    mode: 'disadvantage',
    message: message('bracedSome'),
    targets: targets.join(', '),
    firstDie: true,
  };
}

function toSource(group: Group, actor: RollingActor): RollSource {
  const { entry, targets } = group;
  const { kind, outcome, value, die = 'd20', text, label, source } = entry;
  const name = nameOf(source);
  if (source.status === 'determined' && kind === 'note') return { name, determined: actor.uuid };
  if (source.status === 'braced' && kind === 'disadvantage') return bracedSource(group);
  if (outcome === 'partial') {
    return { name, message: message('partial'), targets: targets.join(', ') };
  }
  if (kind === 'note') return { name, message: label };
  if (outcome === 'note') return { name, message: message('doubtful') };
  if (kind === 'advantage' || kind === 'disadvantage') {
    // Un autre dé que le d20 : au joueur de le poser.
    if (die !== 'd20') return { name, message: message(`${kind}.${die}`) };
    return { name, mode: kind, message: text ? label : undefined };
  }
  return { name, [kind]: value };
}

/** Un état ne donne sa note que si rien d'autre de lui ne joue (Disoriented sur un test de Perception). */
function superfluous({ entry }: Group, all: Group[]): boolean {
  const { status } = entry.source;
  return (
    entry.kind === 'note' &&
    !!status &&
    all.some((other) => other.entry.source.status === status && other.entry.kind !== 'note')
  );
}

/** Exhausted porté par plusieurs effets : une seule pénalité, la somme. */
function mergePenalties(all: Group[]): Group[] {
  const merged: Group[] = [];
  for (const group of all) {
    const { status } = group.entry.source;
    const same =
      group.entry.kind === 'penalty' && status
        ? merged.findIndex(
            ({ entry }) => entry.kind === 'penalty' && entry.source.status === status,
          )
        : -1;
    if (same < 0) {
      merged.push(group);
      continue;
    }
    const { entry, targets } = merged[same]!;
    const names = [entry, group.entry].map(({ source }) => nameOf(source));
    const label = [...new Set(names)].join(', ');
    merged[same] = {
      targets,
      entry: {
        ...entry,
        value: (entry.value ?? 0) + (group.entry.value ?? 0),
        source: { ...entry.source, label },
      },
    };
  }
  return merged;
}

/** Les sources du jet parmi les entrées retenues par `wanted` : celles de la posture, ou les autres. */
export function resolvedSources(
  { actor, skill, isAttack, item }: RollContext,
  wanted: (entry: Entry) => boolean,
): RollSource[] {
  const targets = isAttack ? userTargets() : [];
  const uuids = targets.map(({ document }) => document.uuid);
  const placed = (actor.getActiveTokens?.(false, true) ?? []).length > 0;
  const { modifiers } = ces().rolls.resolve({
    actor: actor as never,
    skill,
    item: item as never,
    targets: uuids,
    // Sans jeton sur la scène, l'attaquant est réputé au contact de sa cible, comme avant le socle.
    ...(!placed && uuids[0] ? { token: uuids[0] } : {}),
  });
  const found = mergePenalties(groups(modifiers.filter(wanted), targets));
  return found.filter((group) => !superfluous(group, found)).map((group) => toSource(group, actor));
}
