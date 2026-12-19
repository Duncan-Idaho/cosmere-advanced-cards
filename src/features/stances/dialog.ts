/** La posture dans la fenêtre de jet ou d'attaque du système : dés, explication, seuil d'opportunité. */
import { followClick, type Mode, type Modes } from './roll-rules';
import { text, type StanceRoll } from './roll-state';

export interface ConfigurationDialog {
  data?: {
    skillTest?: { data: object; advantageMode?: Mode; cacStance?: StanceRoll | undefined };
    plotDie?: { advantageMode?: Mode };
    damageRoll?: { dice?: { advantageMode?: Mode }[] };
  };
}

const DICE = {
  d20: '.roll-config.test .roll.die',
  plot: '.roll-config.plot .roll.die',
  damage: '.roll-config.damage .roll.die',
};

function readModes(app: ConfigurationDialog): Modes {
  return {
    d20: app.data!.skillTest!.advantageMode ?? 'none',
    plot: app.data!.plotDie?.advantageMode ?? 'none',
    damage: (app.data!.damageRoll?.dice ?? []).map((die) => die.advantageMode ?? 'none'),
  };
}

function paint(die: Element, mode: Mode): void {
  die.classList.remove('none', 'advantage', 'disadvantage');
  die.classList.add(mode);
}

function writeModes(app: ConfigurationDialog, element: HTMLElement, modes: Modes): void {
  app.data!.skillTest!.advantageMode = modes.d20;
  if (app.data!.plotDie) app.data!.plotDie.advantageMode = modes.plot;
  app.data!.damageRoll?.dice?.forEach((die, index) => (die.advantageMode = modes.damage[index]!));

  element.querySelectorAll(DICE.d20).forEach((die) => paint(die, modes.d20));
  element.querySelectorAll(DICE.plot).forEach((die) => paint(die, modes.plot));
  element.querySelectorAll<HTMLElement>(DICE.damage).forEach((die) => {
    paint(die, modes.damage[Number(die.dataset.index)] ?? 'none');
  });
}

function advantageLine({ name, advantage }: StanceRoll): string | null {
  if (!advantage) return null;
  const { outcome, die } = advantage;
  if (outcome === 'cancelled') return text('cancelled', { name });
  if (die) return text(`dialog.on.${die}`, { name });
  return text(outcome === 'elsewhere' ? 'dialog.elsewhere' : 'dialog.removed', { name });
}

function note(state: StanceRoll): HTMLElement {
  const block = document.createElement('div');
  block.className = 'cac-stance-note';

  const advantage = advantageLine(state);
  if (advantage) {
    const line = document.createElement('p');
    line.textContent = advantage;
    block.append(line);
  }
  const { opportunity } = state;
  if (opportunity) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    // Sans nom : le formulaire du système ne la lit pas.
    box.className = 'cac-opportunity';
    box.checked = !opportunity.off;
    box.addEventListener('change', (event) => {
      event.stopPropagation();
      opportunity.off = !box.checked;
    });
    label.append(
      box,
      ` ${text('opportunity', { name: state.name, value: String(opportunity.value) })}`,
    );
    block.append(label);
  }
  return block;
}

function showNote(element: HTMLElement, state: StanceRoll): void {
  element.querySelector('.cac-stance-note')?.remove();
  element.querySelector('fieldset')?.append(note(state));
}

/** Appelé à chaque affichage : la fenêtre se redessine quand le joueur change un champ. */
export function showInDialog(
  app: ConfigurationDialog,
  element: HTMLElement,
  state: StanceRoll,
): void {
  writeModes(app, element, readModes(app));
  showNote(element, state);

  const { advantage } = state;
  if (!advantage) return;
  // Après le gestionnaire du système, posé avant nous sur les mêmes dés : lui change le mode, nous suivons.
  for (const die of element.querySelectorAll('.dice-rolls .roll.die')) {
    die.addEventListener('mousedown', () => {
      writeModes(app, element, followClick(advantage, readModes(app)));
      showNote(element, state);
    });
  }
}
