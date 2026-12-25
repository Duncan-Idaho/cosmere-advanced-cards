/** La carte dit d'où vient chaque changement du jet. */
import { messageOf, sourcesOf, text, type RollOptions, type SourceState } from './state';

interface CardRoll {
  total?: number;
  /** Le total avant la limite à 0 (`penalty.ts`). */
  _total?: number;
  terms?: readonly unknown[];
  options?: RollOptions;
}

export interface SourcesMessage {
  isContentVisible?: boolean;
  rolls?: CardRoll[];
}

interface RolledDie {
  results?: { result: number; active?: boolean }[];
}

/**
 * Le premier d20 lancé et le total qu'il donne, pour les cibles que le désavantage ne concerne pas. Rien si un autre
 * désavantage joue aussi : le dé le plus bas vaut alors pour toutes.
 */
function firstDieLine(source: SourceState, sources: SourceState[], roll: CardRoll): string | null {
  const alone = sources.every(
    (other) => other === source || other.effect?.mode !== 'disadvantage' || !isCounted(other),
  );
  if (!source.firstDie || source.effect?.die !== 'd20' || !alone) return null;
  const { results = [] } = (roll.terms?.[0] ?? {}) as RolledDie;
  const kept = results.find(({ active }) => active);
  const total = roll._total ?? roll.total;
  if (results.length < 2 || !kept || total === undefined) return null;
  const first = results[0]!.result;
  return text('firstDie', {
    first: String(first),
    total: String(Math.max(0, total - kept.result + first)),
  });
}

const isCounted = ({ effect }: SourceState) => effect?.outcome !== 'cancelled';

function lines(source: SourceState, sources: SourceState[], roll: CardRoll): string[] {
  const { name, effect, opportunity, complication, bonus, penalty } = source;
  const found: string[] = [];
  if (effect) {
    const { mode, outcome, die } = effect;
    if (outcome === 'cancelled') found.push(text(`${mode}.cancelled`, { name }));
    else found.push(text(`${mode}.card.${die ? `on.${die}` : 'elsewhere'}`, { name }));
  }
  if (opportunity) found.push(text('opportunity', { name, value: String(opportunity.value) }));
  if (complication) found.push(text('complication', { name, value: String(complication.value) }));
  if (bonus) found.push(text('bonus', { name, value: String(bonus.value) }));
  if (penalty) found.push(text('penalty.card', { name, value: String(penalty.value) }));
  return [...found, messageOf(source), firstDieLine(source, sources, roll)].filter(
    (line) => line !== null,
  );
}

/** Montre les sources qu'une fonction a apportées au jet de la carte. */
export function showSources(
  from: string | ((from: string) => boolean),
  message: SourcesMessage,
  html: HTMLElement,
): void {
  if (message.isContentVisible === false) return;
  const roll = message.rolls?.find(({ options }) => sourcesOf(options ?? {}).length);
  const section =
    html.querySelector('.chat-card-section.skill') ?? html.querySelector('.chat-card');
  if (!roll || !section) return;
  const sources = sourcesOf(roll.options ?? {});

  const matches = typeof from === 'string' ? (other: string) => other === from : from;
  const ours = sources.filter((source) => matches(source.from));
  for (const line of ours.flatMap((source) => lines(source, sources, roll))) {
    const paragraph = document.createElement('p');
    paragraph.className = 'cac-roll-source';
    paragraph.textContent = line;
    section.append(paragraph);
  }
}
