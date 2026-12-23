/**
 * Ce qu'un texte d'action annonce d'*Afflicted*, sans Foundry : le montant qui suit le mot (jamais le premier crochet du
 * texte), son type s'il est dit, et l'option à payer en focus. Les textes des actions sont en anglais.
 */
export type Term =
  | { sign: 1 | -1; kind: 'number'; value: number }
  | { sign: 1 | -1; kind: 'dice'; value: string }
  | { sign: 1 | -1; kind: 'data'; path: string }
  | { sign: 1 | -1; kind: 'rank' | 'mod'; skill: string };

export interface Affliction {
  /** `null` : le montant est annoncé mais on ne sait pas le lire. */
  terms: Term[] | null;
  type: string | null;
  focus: { cost: number; perTarget: boolean } | null;
}

export interface Resolver {
  /** La compétence ou le surge de ce nom chez le lanceur. */
  skill(name: string): { rank: number; mod: number } | undefined;
  /** Une référence `@…` d'un jet en ligne. */
  data(path: string): number | undefined;
}

const TYPES = /\b(vital|energy|impact|keen|spirit)\b/i;
/** Devant le mot : on retire, ignore ou mentionne l'état, on ne le pose pas. */
const NOT_POSING =
  /\b(?:remove[sd]?|removing|end(?:s|ed|ing)?|ignore[sd]?|cure[sd]?|lose[sd]?|immune to|no longer|cannot be|can['’]t be|while|whose|if (?:you['’]re|you are|it is|they are|the target is))\s+(?:(?:the|a|an|one|any|all|your|their|its|target['’]s|of)\s+){0,3}$/i;
/** Sans montant entre crochets, seul un verbe de pose fait chercher la suite. */
const POSING = /\b(?:becomes?|make[sd]?(?:\s+\w+){1,3})\s+$/i;
const OPTION = /\b(?:can|may)(?:\s+also)?\s+spend\s+(\d+|one)\s+focus\b/i;
const PER_TARGET = /\bper (?:target|enemy|creature)\b|\bfor each (?:target|enemy|creature)\b/i;

/** Le texte à plat ; les jets en ligne deviennent `[formule]`. */
function plain(html: string): string {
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

export type Defense = 'phy' | 'cog' | 'spi';
const DEFENSES: Record<string, Defense> = { physical: 'phy', cognitive: 'cog', spiritual: 'spi' };

/** La première défense que le texte cite ; physique à défaut. */
export function targetedDefense(html: string): Defense {
  const found = /\b(physical|cognitive|spiritual) defense\b/i.exec(plain(html));
  return DEFENSES[found?.[1]?.toLowerCase() ?? ''] ?? 'phy';
}

/** Le contenu du crochet ouvert en tête de `text`, et ce qui le suit. */
function bracket(text: string): { inside: string; after: string } | null {
  if (!text.startsWith('[')) return null;
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '[') depth++;
    if (text[index] === ']' && --depth === 0) {
      return { inside: text.slice(1, index), after: text.slice(index + 1) };
    }
  }
  return null;
}

const SKILL = String.raw`([a-z]+(?: weaponry)?)`;
const SUBJECT = String.raw`(?:(?:your|its|their|the [a-z]+['’]s) )?`;

function term(text: string, sign: 1 | -1): Term | null {
  if (/^\d+$/.test(text)) return { sign, kind: 'number', value: Number(text) };
  if (/^\d*d\d+$/i.test(text)) return { sign, kind: 'dice', value: text.toLowerCase() };
  const data = /^@(?:actor\.)?([\w.]+)$/.exec(text);
  if (data) return { sign, kind: 'data', path: data[1]! };
  const rank =
    new RegExp(`^${SUBJECT}ranks? in ${SKILL}$`, 'i').exec(text) ??
    new RegExp(`^${SUBJECT}${SKILL} ranks?$`, 'i').exec(text);
  if (rank) return { sign, kind: 'rank', skill: rank[1]! };
  const mod = new RegExp(`^${SUBJECT}${SKILL} mod(?:ifier)?$`, 'i').exec(text);
  if (mod) return { sign, kind: 'mod', skill: mod[1]! };
  return null;
}

function expression(text: string): Term[] | null {
  const parts = text.trim().split(/\s*([+−-])\s*/);
  const terms: Term[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    const sign = index && parts[index - 1] !== '+' ? -1 : 1;
    const found = term(parts[index]!.trim(), sign);
    if (!found) return null;
    terms.push(found);
  }
  return terms;
}

/** Montant et type d'un crochet ou d'une suite de phrase. */
function amount(inside: string): Pick<Affliction, 'terms' | 'type'> {
  const type = TYPES.exec(inside)?.[1]?.toLowerCase() ?? null;
  const rest = inside
    .replace(/[[\]]/g, ' ')
    .replace(new RegExp(TYPES, 'gi'), ' ')
    .replace(/\b(?:average|damage|equal to)\b/gi, ' ')
    .replace(/\s+/g, ' ');
  return { terms: expression(rest), type };
}

function read(before: string, after: string): Pick<Affliction, 'terms' | 'type'> | null {
  const found = bracket(after.trimStart());
  if (found) {
    const { terms, type } = amount(found.inside);
    const next = /^\s*(vital|energy|impact|keen|spirit)\b/i.exec(found.after)?.[1];
    // Un crochet qui n'annonce ni montant ni type n'est pas un montant d'état.
    if (!terms && !type && !/\bdamage\b|\d/i.test(found.inside)) return null;
    return { terms, type: type ?? next?.toLowerCase() ?? null };
  }
  if (!POSING.test(before)) return null;
  const later =
    /\b(vital|energy|impact|keen|spirit)?\s*damage equal to ([^.;,:]*?)(?=[.;,:]| until | for |$)/i.exec(
      after.split(/afflicted/i)[0]!,
    );
  if (!later) return null;
  return { terms: expression(later[2]!), type: later[1]?.toLowerCase() ?? null };
}

/** La phrase qui mène au mot, avec la précédente quand elle dit « If you do ». */
function focusOption(before: string): Affliction['focus'] {
  const sentences = before.split(/[.!?;](?= |$)/);
  let lead = sentences.at(-1)!;
  if (/^\s*if (?:you|it|they) do(?:es)?\b/i.test(lead)) lead = `${sentences.at(-2)}. ${lead}`;
  const option = OPTION.exec(lead);
  if (!option) return null;
  const cost = option[1]!.toLowerCase() === 'one' ? 1 : Number(option[1]);
  return { cost, perTarget: PER_TARGET.test(lead) };
}

/** Les *Afflicted* différents que ce texte pose. */
export function readAfflictions(html: string): Affliction[] {
  const text = plain(html);
  const found = new Map<string, Affliction>();
  for (const match of text.matchAll(/\bafflicted\b/gi)) {
    const before = text.slice(0, match.index);
    if (NOT_POSING.test(before)) continue;
    const value = read(before, text.slice(match.index + match[0].length));
    if (!value) continue;
    const key = JSON.stringify(value);
    if (!found.has(key)) found.set(key, { ...value, focus: focusOption(before) });
  }
  return [...found.values()];
}

/** La formule à poser (`NdM+K` ou `K`), ou `null` si le montant ne se calcule pas. */
export function amountFormula({ terms }: Affliction, resolve: Resolver): string | null {
  if (!terms) return null;
  let dice = '';
  let constant = 0;
  for (const found of terms) {
    if (found.kind === 'dice') {
      if (dice || found.sign < 0) return null;
      dice = found.value;
      continue;
    }
    const value =
      found.kind === 'number'
        ? found.value
        : found.kind === 'data'
          ? resolve.data(found.path)
          : resolve.skill(found.skill)?.[found.kind];
    if (value === undefined) return null;
    constant += found.sign * value;
  }
  if (!dice) return String(Math.max(constant, 0));
  if (dice.startsWith('d')) dice = `1${dice}`;
  return constant ? `${dice}${constant > 0 ? '+' : '-'}${Math.abs(constant)}` : dice;
}
