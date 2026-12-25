/**
 * Les fins qu'on peut choisir (`docs/api.md` du socle, § 3, « Choisir la fin ») et les états d'un pouvoir à qui le bouton
 * en propose, sans Foundry.
 */
import type { EffectTemplate } from '../../ces';

type Duration = NonNullable<EffectTemplate['duration']>;

export const ENDS = [
  'thisTurn',
  'casterStart',
  'casterEnd',
  'targetStart',
  'targetEnd',
  'combat',
  'scene',
] as const;

export type End = (typeof ENDS)[number];

const SCENE = 'cosmere-enhanced-system.sceneEnd';

const DURATIONS: Record<End, Duration> = {
  thisTurn: { value: 0, units: 'turns', expiry: 'turnEnd' },
  casterStart: { value: 1, units: 'turns', expiry: 'turnStart' },
  casterEnd: { value: 1, units: 'turns', expiry: 'turnEnd' },
  targetStart: { value: 1, units: 'turns', expiry: 'turnStart' },
  targetEnd: { value: 1, units: 'turns', expiry: 'turnEnd' },
  combat: { expiry: 'combatEnd' },
  scene: { expiry: SCENE },
};

/** Les combattants en jeu : qui joue, qui a posé, la cible. `null` : hors de toute rencontre lancée. */
export interface Seats {
  running: string | null;
  caster: string | null;
  targets: (string | null)[];
}

/** Les fins à proposer. `self` : l'état va à qui agit, « de la cible » n'aurait pas de sens. */
export function endsFor(
  { running, caster, targets }: Seats,
  combat: boolean,
  self: boolean,
): End[] {
  const available: Record<End, boolean> = {
    thisTurn: !!running,
    casterStart: !!caster,
    casterEnd: !!caster,
    targetStart: !self && targets.every(Boolean),
    targetEnd: !self && targets.every(Boolean),
    combat,
    scene: true,
  };
  return ENDS.filter((end) => available[end]);
}

/** Ce que l'API reçoit pour la cible de ce rang. */
export function endOptions(end: End, seats: Seats, target: number) {
  const combatant =
    end === 'thisTurn'
      ? seats.running
      : end.startsWith('caster')
        ? seats.caster
        : end.startsWith('target')
          ? seats.targets[target]
          : null;
  return { duration: DURATIONS[end], ...(combatant ? { start: { combatant } } : {}) };
}

/** La fin que le pouvoir dit déjà, proposée d'abord. */
export function suggestedEnd(
  { duration, turnOf, target }: EffectTemplate,
  offered: readonly End[],
): End {
  const whose = turnOf === 'origin' || target === 'self' ? 'caster' : 'target';
  const said: End | null =
    duration?.expiry === 'turnStart'
      ? `${whose}Start`
      : duration?.expiry === 'turnEnd'
        ? duration.value === 0
          ? 'thisTurn'
          : `${whose}End`
        : duration?.expiry === 'combatEnd'
          ? 'combat'
          : duration?.expiry === SCENE
            ? 'scene'
            : null;
  return said && offered.includes(said) ? said : offered[0]!;
}

/** Leur fin est un geste, un repos ou une règle : les mêmes que la fenêtre du socle ne demande pas. */
const OWN_END = [
  'braced',
  'burrowing',
  'dead',
  'empowered',
  'exhausted',
  'flying',
  'hidden',
  'prone',
  'surprised',
  'unconscious',
];
const VALUED = ['enhanced', 'diminished', 'depleted'];

/**
 * Les états du pouvoir qui reçoivent un bouton. *Afflicted* a le sien (`../afflicted`) ; un état à valeur dont le pouvoir
 * ne dit pas la valeur ne peut pas être posé d'ici.
 */
export function timedTemplates(applies: readonly EffectTemplate[]): EffectTemplate[] {
  const seen = new Set<string>();
  return applies.filter(({ status, value, target, on }) => {
    if (!status || status === 'afflicted' || OWN_END.includes(status)) return false;
    if (VALUED.includes(status) && !value) return false;
    const id = JSON.stringify([status, value, target, on]);
    return !seen.has(id) && !!seen.add(id);
  });
}
