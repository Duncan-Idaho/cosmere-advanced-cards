/**
 * L'option à payer en focus d'un texte qui annonce *Afflicted*, sans Foundry. L'état, son montant et sa fin sont lus par
 * le socle ; le prix, qu'il ne dit pas, et ce qu'on devine d'un montant incomplet le sont ici, dans le même ordre que ses
 * entrées. Les textes sont en anglais.
 */
import { plainText } from '../../attack-cards';

export interface FocusOption {
  cost: number;
  perTarget: boolean;
}

/** Devant le mot : on retire, ignore ou mentionne l'état, on ne le pose pas. */
const NOT_POSING =
  /\b(?:remove[sd]?|removing|end(?:s|ed|ing)?|ignore[sd]?|cure[sd]?|lose[sd]?|immune to|no longer|cannot be|can['’]t be|while|whose|if (?:you['’]re|you are|it is|they are|the target is))\s+(?:(?:the|a|an|one|any|all|your|their|its|target['’]s|of)\s+){0,3}$/i;
/** Le montant qui suit le mot : entre crochets (un jet en ligne y ajoute les siens), ou « damage equal to … ». */
const BRACKET = /^\s*\[(?:[^[\]]|\[[^\]]*\])*\]\s*(?:(?:vital|energy|impact|keen|spirit)\b)?/i;
const EQUAL = /^[^.;:]*?\bdamage equal to [^.;,:]*/i;
const OPTION = /\b(?:can|may)(?:\s+also)?\s+spend\s+(\d+|one)\s+focus\b/i;
const PER_TARGET = /\bper (?:target|enemy|creature)\b|\bfor each (?:target|enemy|creature)\b/i;

/** La phrase qui mène au mot, avec la précédente quand elle dit « If you do ». */
function optionBefore(before: string): FocusOption | null {
  const sentences = before.split(/[.!?;](?= |$)/);
  let lead = sentences.at(-1)!;
  if (/^\s*if (?:you|it|they) do(?:es)?\b/i.test(lead)) lead = `${sentences.at(-2)}. ${lead}`;
  const option = OPTION.exec(lead);
  if (!option) return null;
  const cost = option[1]!.toLowerCase() === 'one' ? 1 : Number(option[1]);
  return { cost, perTarget: PER_TARGET.test(lead) };
}

export interface Announced {
  focus: FocusOption | null;
  /** Ce que le texte dit du montant : la fenêtre le propose quand le socle n'a pas pu le lire en entier. */
  hint: { formula: string; damageType: string };
}

function hintOf(amount: string): Announced['hint'] {
  const dice = /\b\d+d\d+(?:\s*[+-]\s*\d+)?/i.exec(amount)?.[0].replace(/\s+/g, '');
  const type = /\b(?:vital|energy|impact|keen|spirit)\b/i.exec(amount)?.[0].toLowerCase();
  return { formula: dice ?? '', damageType: type ?? 'vital' };
}

/** Chaque *Afflicted* différent que ce texte pose, dans l'ordre. */
export function announced(html: string): Announced[] {
  const text = plainText(html);
  const found = new Map<string, Announced>();
  for (const { index } of text.matchAll(/\bafflicted\b/gi)) {
    const before = text.slice(0, index);
    if (NOT_POSING.test(before)) continue;
    const after = text.slice(index + 'afflicted'.length);
    const bracket = BRACKET.exec(after)?.[0].trim();
    const amount = bracket ?? EQUAL.exec(after)?.[0].trim();
    if (bracket && !/\d|\b(?:damage|vital|energy|impact|keen|spirit)\b/i.test(bracket)) continue;
    if (!amount || found.has(amount)) continue;
    found.set(amount, { focus: optionBefore(before), hint: hintOf(amount) });
  }
  return [...found.values()];
}
