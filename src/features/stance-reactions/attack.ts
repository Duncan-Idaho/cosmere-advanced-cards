/** Ce qu'une carte d'attaque dit des réactions de posture, sans Foundry. */
import type { Stance } from '../stances/stance';

/** `null` : la carte ne le dit pas (attaque d'adversaire sans arme). */
export type Reach = 'melee' | 'ranged' | null;

export interface Attack {
  /** Total du test d'attaque. */
  total: number;
  reach: Reach;
}

export type Reaction =
  { stance: 'ironstance' } | { stance: 'vinestance'; grazedOnly: boolean; meleeUnknown: boolean };

/**
 * La réaction qu'ouvre l'attaque à une cible en posture. La carte ne dit pas quelle défense est visée : comparaison à
 * la défense physique. Une éraflure est une attaque ratée.
 */
export function reactionFor(
  stance: Stance | null,
  attack: Attack,
  physicalDefense: number,
): Reaction | null {
  const hit = attack.total >= physicalDefense;
  if (stance === 'ironstance') return hit ? null : { stance };
  if (stance === 'vinestance' && attack.reach !== 'ranged') {
    return { stance, grazedOnly: !hit, meleeUnknown: attack.reach === null };
  }
  return null;
}
