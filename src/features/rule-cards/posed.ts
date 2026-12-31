/** Ce qu'une action a posé et retiré, cible par cible : les lignes de sa carte, et leur annulation (#190). */
import {
  actorFromUuid,
  cardButton,
  isBack,
  redraw,
  statusLabel,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, type RuleEvent, type UndoToken } from '../../ces';
import { text } from './events';

/** Un état posé, ou des niveaux ajoutés. */
interface Placed {
  kind: 'placed';
  actor: string;
  name: string;
  status: string;
  /** L'état avec son montant (`Afflicted [1d4 vital]`). */
  label: string;
  effect: string;
  /** Les niveaux ajoutés à un effet qui était déjà là, et ceux qu'il a depuis. */
  levels?: { added: number; total: number };
}

/** Un état retiré, ou des niveaux ; `undo` : de quoi les remettre. */
interface Taken {
  kind: 'taken';
  actor: string;
  name: string;
  status: string;
  label: string;
  undo?: UndoToken;
}

export type Done = Placed | Taken;

const labelOf = (status: string, name: string) => {
  const label = statusLabel(status);
  return name.startsWith(`${label} [`) ? name : label;
};

/** Ce que l'action vient de faire. Un état que la cible avait déjà n'en est pas : l'annuler lui prendrait le sien. */
export function doneBy({ changes }: RuleEvent): Done[] {
  const placed: Placed[] = [];
  const taken: Taken[] = [];
  for (const { actor, status, change, before, after, undo } of changes) {
    const common = { actor, status, name: actorFromUuid(actor)?.name ?? '' };
    if (change === 'applied' && !before && after) {
      const label = labelOf(status, after.label);
      placed.push({ kind: 'placed', ...common, label, effect: after.effect });
    } else if (change === 'level' && before && after && after.level > before.level) {
      const levels = { added: after.level - before.level, total: after.level };
      const label = statusLabel(status);
      placed.push({ kind: 'placed', ...common, label, effect: after.effect, levels });
    } else if (before && (change === 'removed' || change === 'level')) {
      const label = labelOf(status, before.label);
      taken.push({ kind: 'taken', ...common, label, ...(undo && { undo }) });
    }
  }
  // Réutiliser l'action refait son effet : l'ancien n'est pas à remettre, sans quoi annuler ne lâcherait rien.
  const remade = ({ actor, status }: Taken) =>
    placed.some((one) => one.actor === actor && one.status === status);
  return [...taken.filter((one) => !remade(one)), ...placed];
}

/** Une carte qui sert plusieurs fois garde tout ; un même effet, posé de nouveau, n'y est qu'une fois. */
export const joined = (earlier: Done[], added: Done[]): Done[] => {
  const again = (one: Done) =>
    one.kind === 'placed' &&
    added.some(
      (other) =>
        other.kind === 'placed' && other.effect === one.effect && other.status === one.status,
    );
  return [...earlier.filter((one) => !again(one)), ...added];
};

interface Bearer extends CardActor {
  effects: {
    get(id: string): { origin?: string | null; system?: { stacks?: number | null } } | undefined;
  };
}

/** Ce qui est posé est encore là, et vient bien de cette action ; ce qui est retiré ne l'est plus. */
function stands(done: Done, item: unknown, isLast: (effect: string) => boolean): boolean {
  const actor = actorFromUuid<Bearer>(done.actor);
  if (!actor) return false;
  if (done.kind === 'taken') return !done.undo || !isBack(actor, done.undo);
  const effect = actor.effects.get(done.effect.split('.').at(-1)!);
  if (!effect) return false;
  if (done.levels) return (effect.system?.stacks ?? 1) >= done.levels.total;
  // L'effet d'une condition a toujours le même identifiant : reposé autrement ou par une autre carte, il n'est plus à
  // celle-ci.
  return effect.origin === item && isLast(done.effect);
}

async function undo(entries: Done[]): Promise<boolean> {
  let refused = false;
  const attempt = async (writing: ReturnType<ReturnType<typeof ces>['states']['restore']>) => {
    const result = await writing;
    // Sans MJ, le socle le dit lui-même ; un état déjà parti n'est pas un refus.
    if (!result.ok && result.refused !== 'absent') refused = true;
  };
  const { states } = ces();
  const removed = new Set<string>();
  for (const done of entries) {
    // Un effet peut porter plusieurs états : il ne se retire qu'une fois.
    if (done.kind !== 'placed' || removed.has(done.effect)) continue;
    removed.add(done.effect);
    const options = done.levels && { levels: done.levels.added };
    await attempt(states.remove(done.actor, done.effect, options));
  }
  for (const done of entries) {
    if (done.kind === 'taken' && done.undo) await attempt(states.restore(done.undo));
  }
  return refused;
}

const KEYS = {
  placed: ['placed', 'placedUndone'],
  taken: ['taken', 'takenUndone'],
} as const;

/** Une ligne par état ; pour qui a joué l'action et le MJ, un bouton par personnage. */
export function drawDone(
  feature: string,
  message: CardMessage,
  section: Element,
  entries: Done[],
  { item, canUndo, isLast }: { item: unknown; canUndo: boolean; isLast(effect: string): boolean },
): void {
  const standing = new Set(entries.filter((done) => stands(done, item, isLast)));
  for (const done of entries) {
    const line = document.createElement('p');
    line.className = `cac-rule-${done.kind}`;
    line.textContent = text(KEYS[done.kind][standing.has(done) ? 0 : 1], {
      status: done.label,
      name: done.name,
    });
    section.append(line);
  }
  if (!canUndo) return;
  const undoable = entries.filter((done) => done.kind === 'placed' || done.undo);
  const actors = [...new Set(undoable.map(({ actor }) => actor))];
  for (const actor of actors) {
    const own = undoable.filter((done) => done.actor === actor);
    const left = own.filter((done) => standing.has(done));
    const label = actors.length > 1 ? text('undoOn', { name: own[0]!.name }) : text('undo');
    section.append(
      cardButton(
        feature,
        message,
        { className: 'cac-rule-undo', icon: 'fa-rotate-left', label },
        left.length > 0,
        async () => {
          const refused = await undo(left);
          // Une carte ancienne n'est pas redessinée quand un personnage change.
          if (!refused) redraw(message);
          return refused;
        },
      ),
    );
  }
}
