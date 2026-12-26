/** Une carte d'attaque du système : son total, ses cibles, et celles qu'elle touche. */
export type Defense = 'phy' | 'cog' | 'spi';

const SYSTEM_ID = 'cosmere-rpg';

export interface AttackMessage {
  hasSkillTest: boolean;
  d20Rolls: { total?: number }[];
  damageRolls: { options: { damageType?: string } }[];
  getFlag(scope: string, key: string): unknown;
}

export interface CardTarget {
  uuid: string;
  def: Record<Defense, number>;
}

/** Le total du test d'attaque, ou `null` : la carte n'a pas de jet d'attaque. */
export function attackTotal(message: AttackMessage): number | null {
  if (!message.hasSkillTest || !message.damageRolls.length) return null;
  if (message.damageRolls.some((roll) => roll.options.damageType === 'heal')) return null;
  return message.d20Rolls[0]?.total ?? null;
}

export const cardTargets = (message: AttackMessage) =>
  (message.getFlag(SYSTEM_ID, 'message.targets') as CardTarget[] | undefined) ?? [];

/** Les cibles de la carte que l'attaque touche : une éraflure est une attaque ratée. */
export const hitTargets = (message: AttackMessage, total: number, defense: Defense) =>
  cardTargets(message).filter((target) => total >= target.def[defense]);

interface Defender {
  system: { defenses: Record<Defense, { value: number }> };
}

/**
 * Les cibles au moment du clic : celles de la carte, sinon les jetons visés. `onHit` : seulement celles que l'attaque
 * touche (une éraflure est une attaque ratée). Rend ce qui manque quand il n'y en a aucune.
 */
export function aimedTargets<Target>(
  message: AttackMessage,
  defense: Defense,
  onHit: boolean,
): Target[] | 'noHit' | 'noTarget' {
  const total = onHit ? attackTotal(message) : null;
  const own = cardTargets(message);
  if (own.length && (total !== null || !onHit)) {
    const kept = total === null ? own : hitTargets(message, total, defense);
    const resolve = (globalThis as unknown as { fromUuidSync(uuid: string): Target | null })
      .fromUuidSync;
    return kept.length ? kept.flatMap(({ uuid }) => resolve(uuid) ?? []) : 'noHit';
  }
  const targeted = [...game.user!.targets].flatMap(
    (token) => (token.actor as unknown as (Target & Defender) | null) ?? [],
  );
  if (!targeted.length) return 'noTarget';
  if (total === null) return targeted;
  const hit = targeted.filter((actor) => total >= actor.system.defenses[defense].value);
  return hit.length ? hit : 'noHit';
}

/** Le texte à plat ; les jets en ligne deviennent `[formule]`. */
export function plainText(html: string): string {
  return html
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/\[\[lookup [^\]]*\]\](?:\{([^}]*)\})?/gi, '$1')
    .replace(
      /\[\[(?!\[)\s*(?:\/(?:r|roll|damage)\b|damage\b)?\s*([^[\]]*)\]\](?:\{[^}]*\})?/gi,
      '[$1]',
    )
    .replace(/<\/(?:p|li|div|h\d|tr)>/gi, '. ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, '’')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

const DEFENSES: Record<string, Defense> = { physical: 'phy', cognitive: 'cog', spiritual: 'spi' };

/** La première défense que le texte d'un pouvoir cite ; physique à défaut. */
export function targetedDefense(html: string): Defense {
  const found = /\b(physical|cognitive|spiritual) defense\b/i.exec(plainText(html));
  return DEFENSES[found?.[1]?.toLowerCase() ?? ''] ?? 'phy';
}
