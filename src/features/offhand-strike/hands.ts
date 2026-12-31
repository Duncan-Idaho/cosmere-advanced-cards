/**
 * Les mains qui ont frappé ce tour, en mémoire du client qui attaque. Un personnage a un tour par round : elles
 * s'oublient au round suivant, et dès que son tour commence dans le suivi de combat. Hors rencontre, rien n'est compté.
 */
export type Hand = 'main' | 'off';
export type StrikeKind = 'weapon' | 'unarmed';

interface Combat {
  id: string;
  round: number;
  started: boolean;
  combatants: Iterable<{ id: string; actor: { uuid: string } | null }>;
}

const memory = new Map<string, { turn: string; hands: Map<Hand, StrikeKind> }>();

/** Le tour en cours de ce personnage, ou `null` hors d'une rencontre lancée. */
function turnOf(actor: string): string | null {
  const { combats } = game as unknown as { combats?: Iterable<Combat> };
  for (const { id, round, started, combatants } of combats ?? []) {
    if (started && [...combatants].some((one) => one.actor?.uuid === actor)) {
      return `${id}:${round}`;
    }
  }
  return null;
}

/** Les mains déjà prises ce tour et par quoi, ou `null` hors rencontre. */
export function handsUsed(actor: string): ReadonlyMap<Hand, StrikeKind> | null {
  const turn = turnOf(actor);
  if (!turn) return null;
  const known = memory.get(actor);
  return known?.turn === turn ? known.hands : new Map();
}

export function rememberStrike(actor: string, hands: readonly Hand[], kind: StrikeKind): void {
  const turn = turnOf(actor);
  if (!turn) return;
  const taken = new Map(handsUsed(actor));
  // Les mains nues restent dites : c'est après elles que l'arme de cette main se rappelle.
  for (const hand of hands) if (taken.get(hand) !== 'unarmed') taken.set(hand, kind);
  memory.set(actor, { turn, hands: taken });
}

/** `combatTurnChange` : chez tous les clients, quand le suivi passe à un autre combattant. */
export function watchTurns(): void {
  memory.clear();
  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };
  hooks.on(
    'combatTurnChange',
    (combat: Combat, previous: { combatantId?: string }, current: { combatantId?: string }) => {
      if (!current.combatantId || current.combatantId === previous.combatantId) return;
      const uuid = [...combat.combatants].find(({ id }) => id === current.combatantId)?.actor?.uuid;
      if (uuid) memory.delete(uuid);
    },
  );
}
