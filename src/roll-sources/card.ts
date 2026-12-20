/** La carte dit d'où vient chaque changement du jet. */
import { sourcesOf, text, type RollOptions, type SourceState } from './state';

export interface SourcesMessage {
  isContentVisible?: boolean;
  rolls?: { options?: RollOptions }[];
}

function lines({ name, effect, opportunity, message, penalty }: SourceState): string[] {
  const found: string[] = [];
  if (effect) {
    const { mode, outcome, die } = effect;
    if (outcome === 'cancelled') found.push(text(`${mode}.cancelled`, { name }));
    else found.push(text(`${mode}.card.${die ? `on.${die}` : 'elsewhere'}`, { name }));
  }
  if (opportunity) found.push(text('opportunity', { name, value: String(opportunity.value) }));
  if (penalty) found.push(text('penalty.card', { name, value: String(penalty.value) }));
  if (message) found.push(game.i18n!.format(message, { name }));
  return found;
}

/** Montre les sources qu'une fonction a apportées au jet de la carte. */
export function showSources(
  from: string | ((from: string) => boolean),
  message: SourcesMessage,
  html: HTMLElement,
): void {
  if (message.isContentVisible === false) return;
  const sources = (message.rolls ?? [])
    .map((roll) => sourcesOf(roll.options ?? {}))
    .find((found) => found.length);
  const section =
    html.querySelector('.chat-card-section.skill') ?? html.querySelector('.chat-card');
  if (!sources || !section) return;

  const matches = typeof from === 'string' ? (other: string) => other === from : from;
  for (const line of sources.filter((source) => matches(source.from)).flatMap(lines)) {
    const paragraph = document.createElement('p');
    paragraph.className = 'cac-roll-source';
    paragraph.textContent = line;
    section.append(paragraph);
  }
}
