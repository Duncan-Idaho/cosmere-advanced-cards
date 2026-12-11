/** Répartition d'un dé de récupération entre santé et focus, bornée par ce qui manque jusqu'aux maximums. */
export type Side = 'hea' | 'foc';
export type Split = Record<Side, number>;

interface Resource {
  value: number;
  max: { value: number };
}

export interface Recovering {
  system: { resources: Record<Side, Resource> };
}

/** Les points que chaque ressource peut encore recevoir. */
export function rooms(actor: Recovering): Split {
  const room = ({ value, max }: Resource) => Math.max(0, max.value - value);
  const { hea, foc } = actor.system.resources;
  return { hea: room(hea), foc: room(foc) };
}

/** Le côté saisi est borné ; l'autre reçoit le reste du jet, dans la limite de sa place. */
export function adjustSplit(total: number, room: Split, side: Side, value: number): Split {
  const typed = Math.max(0, Math.min(Math.trunc(value) || 0, room[side], total));
  const other = side === 'hea' ? 'foc' : 'hea';
  const rest = Math.max(0, Math.min(total - typed, room[other]));
  return side === 'hea' ? { hea: typed, foc: rest } : { hea: rest, foc: typed };
}

/** La santé d'abord, le reste en focus. */
export function defaultSplit(total: number, room: Split): Split {
  return adjustSplit(total, room, 'hea', total);
}
