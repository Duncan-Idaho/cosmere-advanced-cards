/** Quelles annonces du socle donnent une carte, à qui, et ce qu'elle dit. */
import { actorFromUuid, gmIds, ownerIds, type CardActor } from '../../cards';
import { ces, type RuleEvent, type RuleRequest } from '../../ces';
import { MODULE_ID } from '../../constants';
import * as afflicted from '../afflicted';
import * as heal from '../heal';
import { healKind, type SystemItem } from '../heal/system';
import * as zeroHealth from '../zero-health';

export const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.ruleCards.${key}`, data);

const documentOf = <T>(uuid: unknown): T | null =>
  typeof uuid === 'string'
    ? (globalThis as unknown as { fromUuidSync(uuid: string): T | null }).fromUuidSync(uuid)
    : null;

const itemOf = ({ data }: RuleRequest) => documentOf<SystemItem>(data.item);
const isBrace = (request: RuleRequest) => itemOf(request)?.system.id === 'brace';

/** Le réglage qui montre les cartes de cette règle. */
export const isShown = ({ rule }: Pick<RuleEvent, 'rule'>, ruleCards: boolean) =>
  rule === 'health.recover' ? zeroHealth.isActive() : ruleCards;

/**
 * Une carte à bouton pour une règle en manuel : seulement pour les règles qui en avaient une avant le socle. La santé à 0
 * a la sienne (`zero-health/`), Afflicted son bouton sur la carte du pouvoir, un mort qu'on soigne celui du soin.
 */
export function isOffered({ rule, request }: RuleEvent): boolean {
  const item = itemOf(request);
  switch (rule) {
    case 'health.recover':
    case 'injury.state':
      return true;
    case 'life.return':
      return !(heal.isActive() && healKind(item) === 'field');
    case 'action.use':
      return !(afflicted.isActive() && item && afflicted.coversUse(item));
    default:
      return false;
  }
}

/** Le socle n'a pas pu lire les dégâts d'un Afflicted, même en auto : à faire à la main. */
export const isReminder = ({ rule, phase, mode }: RuleEvent) =>
  rule === 'afflicted.turnEnd' && phase === 'due' && mode === 'auto';

/** Une carte qui dit ce que le socle a fait seul. */
export function isAnnounced({ rule, request }: RuleEvent): boolean {
  switch (rule) {
    case 'surprised.turnEnd':
    case 'empowered.refill':
    case 'empowered.rest':
    case 'exhausted.longRest':
    case 'health.recover':
    case 'injury.state':
      return true;
    case 'action.use':
      return isBrace(request);
    default:
      return false;
  }
}

interface Combatant {
  id: string;
  hidden: boolean;
  actor: { uuid: string } | null;
}

/** Tous ses combattants sont cachés : les joueurs ne doivent rien en lire. */
function isHidden({ actor, combat, combatant }: RuleRequest): boolean {
  const { combats } = game as unknown as {
    combats: Iterable<{ id: string; combatants: Iterable<Combatant> }>;
  };
  const own = [...combats]
    .filter(({ id }) => !combat || id === combat)
    .flatMap(({ combatants }) => [...combatants])
    .filter((one) => (combatant ? one.id === combatant : one.actor?.uuid === actor));
  return own.length > 0 && own.every(({ hidden }) => hidden);
}

export interface Audience {
  whisper: string[];
  blind?: boolean;
  /** Masquée aussi à son auteur, s'il est un joueur. */
  gmOnly?: boolean;
}

/**
 * À qui va la carte ; `whisper` vide : à tous. Un joueur peut l'écrire, pour un adversaire qu'on lui a confié : ce qui
 * est au MJ seul lui est alors masqué.
 */
export function audienceOf(event: RuleEvent, actor: CardActor): Audience {
  const { whisper, blind } = recipientsOf(event, actor);
  const gms = gmIds();
  const gmOnly =
    actor.type === 'adversary' && whisper.length > 0 && whisper.every((id) => gms.includes(id));
  return { whisper, ...(blind && { blind }), ...(gmOnly && { gmOnly }) };
}

function recipientsOf(event: RuleEvent, actor: CardActor): Audience {
  const { rule, request, phase } = event;
  if (rule === 'injury.state') {
    // Comme la carte de blessure, dont la visibilité est celle du jet.
    const { messages } = game as unknown as {
      messages: { get(id: string): { whisper: string[]; blind: boolean } | undefined };
    };
    const source = messages.get(String(request.data.message));
    if (source) return { whisper: [...source.whisper], blind: source.blind };
  }
  // Caché : ni les autres joueurs, ni personne pour un adversaire. Ses propriétaires, eux, le savent.
  if (isHidden(request)) return { whisper: ownerIds(actor) };
  const forOwners =
    (phase === 'due' && !isReminder(event)) ||
    ['exhausted.longRest', 'health.recover', 'injury.state'].includes(rule);
  return { whisper: forOwners ? ownerIds(actor) : [] };
}

const statusLabel = (status: string) => {
  const { COSMERE } = CONFIG as unknown as {
    COSMERE: { statuses: Record<string, { label: string } | undefined> };
  };
  const label = COSMERE.statuses[status]?.label;
  // Braced est au socle, pas au système.
  return label ? game.i18n!.localize(label) : status.charAt(0).toUpperCase() + status.slice(1);
};

const namesOf = (uuids: unknown) =>
  (Array.isArray(uuids) ? uuids : [])
    .flatMap((uuid) => actorFromUuid(uuid as string)?.name ?? [])
    .join(', ');

/** Ce que l'action en attente poserait et retirerait. */
function useLines(request: RuleRequest): string[] {
  const item = itemOf(request);
  const rule = item && ces().catalog.find(item);
  const lines: string[] = item ? [text('action', { item: item.name })] : [];
  const self = actorFromUuid(request.actor)?.name ?? '';
  const targets = namesOf(request.data.targets);
  const names = (own: boolean) => (own ? self : targets);
  const { data } = request;
  for (const { status, from } of rule?.removes ?? []) {
    const on = names(from === 'self');
    if (on) lines.push(text('removes', { status: statusLabel(status), names: on }));
  }
  for (const { status, target, on, value } of rule?.applies ?? []) {
    // En auto, l'objet qui le dit lui-même a déjà posé ce qui ne dépend pas d'une touche.
    const done = data.only === 'offered' && rule!.from === 'item' && on === 'use' && !!value;
    const who = names(target === 'self');
    if (!status || !who || done) continue;
    const key = on === 'hit' ? 'appliesOnHit' : 'applies';
    lines.push(text(key, { status: statusLabel(status), names: who }));
  }
  return [...new Set(lines)];
}

interface Injury {
  system: { type?: string; duration?: { initial?: number | null } };
}

/** L'état que la blessure porte, et combien de temps. */
function injuryLines({ request, changes }: RuleEvent): string[] {
  const injury = documentOf<Injury>(request.data.injury);
  const states = changes.flatMap(({ after }) =>
    after ? [after.active ? after.label : `${after.label} (${text('injury.atCombat')})`] : [],
  );
  const { type } = request.data;
  const duration =
    type === 'death'
      ? []
      : type === 'permanent_injury'
        ? [text('injury.permanent')]
        : [text('injury.days', { days: String(injury?.system.duration?.initial ?? 0) })];
  return [[...states, ...duration].join(', ')].filter(Boolean);
}

/** Le texte de la carte : la phrase du socle, puis ce que ce module y ajoute. */
export function linesOf(event: RuleEvent, actor: CardActor): string[] {
  const { rule, phase, request, label } = event;
  if (rule === 'action.use') {
    const brace = isBrace(request)
      ? [
          text(ces().states.has(actor, 'prone') ? 'brace.prone' : 'brace.cover', {
            name: actor.name,
          }),
        ]
      : [];
    if (phase === 'done') return brace.length ? brace : [label];
    return [label, ...useLines(request), ...brace];
  }
  if (rule === 'injury.state' && phase === 'done') return [label, ...injuryLines(event)];
  return [label];
}
