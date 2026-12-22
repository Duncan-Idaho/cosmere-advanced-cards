/**
 * Règles de position des postures (#40), sans Foundry. Les distances sont en cases, entre les bords des jetons : la
 * portée réelle et le terrain peuvent les démentir, les messages disent donc « semble ».
 */

export interface Piece {
  id: string;
  /** Disposition du jeton : amical 1, neutre 0, hostile -1, secret -2. */
  disposition: number;
  /** Coin et taille en cases ; `z` est l'altitude en cases. */
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  /** Portée en cases : 1, ou 2 avec une arme à allonge. */
  reach: number;
  stance: string | null;
}

/** La place d'un jeton, en cases. */
export type Placed = Pick<Piece, 'x' | 'y' | 'z' | 'width' | 'height'>;

interface TokenPosition {
  x: number;
  y: number;
  elevation: number;
  width: number;
  height: number;
}

/**
 * La place d'un jeton sur la grille de sa scène : la mesure de toutes les règles de distance du module. Elle lit les
 * données enregistrées (`_source`) : pendant l'animation d'un déplacement, `x` et `y` du document sont en route, et la
 * règle doit juger l'arrivée (#114).
 */
export function placeOf(
  token: TokenPosition & { _source?: TokenPosition },
  grid: { size: number; distance: number },
): Placed {
  const { x, y, elevation, width, height } = token._source ?? token;
  return { x: x / grid.size, y: y / grid.size, z: elevation / grid.distance, width, height };
}

/** Une case vide entre deux jetons compte 1 : à portée si l'écart reste sous la portée. */
function gap(a: Placed, b: Placed): number {
  const axis = (from: number, size: number, to: number, otherSize: number) =>
    Math.max(0, to - (from + size), from - (to + otherSize));
  return Math.max(
    axis(a.x, a.width, b.x, b.width),
    axis(a.y, a.height, b.y, b.height),
    axis(a.z, Math.max(a.width, a.height), b.z, Math.max(b.width, b.height)),
  );
}

/** `target` semble-t-il à portée de `from` ? */
export const inReach = (from: Placed & Pick<Piece, 'reach'>, target: Placed): boolean =>
  gap(from, target) < from.reach;

const areEnemies = (a: Piece, b: Piece) => a.disposition * b.disposition === -1;
const areAllies = (a: Piece, b: Piece) =>
  a.id !== b.id && a.disposition === b.disposition && Math.abs(a.disposition) === 1;

export const enemiesInReach = (self: Piece, others: readonly Piece[]): Piece[] =>
  others.filter((other) => areEnemies(self, other) && inReach(self, other));

export type FlurryStance = 'flamestance' | 'windstance';

/**
 * La posture du personnage semble-t-elle lui donner son action gratuite ? Flame : un seul ennemi à portée, et aucun
 * allié à portée de cet ennemi ni du personnage. Wind : au moins deux ennemis à portée.
 */
export function flurry(self: Piece, others: readonly Piece[]): FlurryStance | null {
  const enemies = enemiesInReach(self, others);
  if (self.stance === 'windstance') return enemies.length >= 2 ? 'windstance' : null;
  if (self.stance !== 'flamestance' || enemies.length !== 1) return null;
  const enemy = enemies[0]!;
  const allyNearby = others.some(
    (other) => areAllies(self, other) && (inReach(self, other) || inReach(enemy, other)),
  );
  return allyNearby ? null : 'flamestance';
}

export interface StoneGuard {
  guard: Piece;
  /** Les alliés attaqués qui ne sont pas eux-mêmes en Stonestance. */
  victims: Piece[];
}

/** Les personnages en Stonestance dont la posture pèse sur cette attaque. */
export function stoneGuards(
  attacker: Piece,
  targets: readonly Piece[],
  pieces: readonly Piece[],
): StoneGuard[] {
  return pieces
    .filter(
      (guard) =>
        guard.stance === 'stonestance' && areEnemies(guard, attacker) && inReach(guard, attacker),
    )
    .map((guard) => ({
      guard,
      victims: targets.filter(
        (target) => areAllies(guard, target) && target.stance !== 'stonestance',
      ),
    }))
    .filter(({ victims }) => victims.length > 0);
}
