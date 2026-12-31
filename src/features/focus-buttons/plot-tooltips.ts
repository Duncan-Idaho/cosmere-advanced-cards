/** Ce que veulent dire les symboles d'opportunité et de complication d'une carte, au survol. */
import { MODULE_ID } from '../../constants';

/**
 * Les symboles du système : dans le total d'un test (`rpg:src/templates/chat/roll-d20.hbs:11`), et la face du dé
 * d'intrigue dans le détail du jet (`rpg:src/system/constants/index.ts:43-45`).
 */
const SYMBOLS = {
  opportunity: '.dice-total .cosmere-icon.opportunity, img[src$="/dp_op.svg"]',
  complication:
    '.dice-total .cosmere-icon.complication, img[src$="/dp_c2.svg"], img[src$="/dp_c4.svg"]',
};

export function explainPlot(html: HTMLElement): void {
  for (const [outcome, selector] of Object.entries(SYMBOLS)) {
    for (const symbol of html.querySelectorAll<HTMLElement>(selector)) {
      symbol.dataset.tooltip = `${MODULE_ID}.focusButtons.plot.${outcome}`;
    }
  }
}
