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
