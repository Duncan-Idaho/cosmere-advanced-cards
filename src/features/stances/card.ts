/** La carte dit d'où vient l'avantage, et quel seuil d'opportunité vaut. */
import { text, type StanceRoll } from './roll-state';

export interface StanceMessage {
  isContentVisible?: boolean;
  rolls?: { options?: { cacStance?: StanceRoll } }[];
}

function lines({ name, advantage, opportunity }: StanceRoll): string[] {
  const found: string[] = [];
  if (advantage) {
    const { outcome, die } = advantage;
    if (outcome === 'cancelled') found.push(text('cancelled', { name }));
    else found.push(text(die ? `card.on.${die}` : 'card.elsewhere', { name }));
  }
  if (opportunity) {
    found.push(text('opportunity', { name, value: String(opportunity.value) }));
  }
  return found;
}

export function showOnCard(message: StanceMessage, html: HTMLElement): void {
  if (message.isContentVisible === false) return;
  const state = message.rolls?.find((roll) => roll.options?.cacStance)?.options?.cacStance;
  if (!state) return;
  const section =
    html.querySelector('.chat-card-section.skill') ?? html.querySelector('.chat-card');
  if (!section) return;

  for (const line of lines(state)) {
    const paragraph = document.createElement('p');
    paragraph.className = 'cac-stance-card';
    paragraph.textContent = line;
    section.append(paragraph);
  }
}
