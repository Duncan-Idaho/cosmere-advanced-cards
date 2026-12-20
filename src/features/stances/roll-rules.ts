/** Ce qu'une posture change à un jet (#37) : règles seules, sans Foundry. */
import type { Stance } from './stance';

/** La compétence dont la posture avantage les tests. */
const ADVANTAGE_SKILL: Partial<Record<Stance, string>> = {
  flamestance: 'inm',
  ironstance: 'ins',
  windstance: 'agi',
};

const PHYSICAL_SKILLS = ['agi', 'ath', 'hwp', 'lwp', 'stl', 'thv'];
const OPPORTUNITY = 20;
const BLOOD_BONUS = 2;

export const grantsAdvantage = (stance: Stance, skill: string | null | undefined) =>
  !!skill && ADVANTAGE_SKILL[stance] === skill;

export const widensOpportunity = (
  stance: Stance,
  skill: string | null | undefined,
  isAttack: boolean,
) => stance === 'bloodstance' && (isAttack || PHYSICAL_SKILLS.includes(skill ?? ''));

/** Le seuil d'opportunité abaissé, à partir de celui de l'action s'il en a un. */
export const lowerOpportunity = (threshold: unknown) =>
  (typeof threshold === 'number' ? threshold : OPPORTUNITY) - BLOOD_BONUS;
