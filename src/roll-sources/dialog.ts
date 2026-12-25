/** Les sources dans la fenêtre de jet ou d'attaque du système : dés, explications, seuil d'opportunité. */
import { followClick, type Effect, type Mode, type Modes } from './rules';
import { messageOf, text, type RollState } from './state';

export interface ConfigurationDialog {
  data?: {
    skillTest?: {
      data: object;
      advantageMode?: Mode;
      cacSources?: RollState | null | undefined;
    };
    plotDie?: { advantageMode?: Mode };
    damageRoll?: { dice?: { advantageMode?: Mode }[] };
  };
}

const DICE = {
  d20: '.roll-config.test .roll.die',
  plot: '.roll-config.plot .roll.die',
  damage: '.roll-config.damage .roll.die',
};

export function readModes(app: ConfigurationDialog): Modes {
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

function effectLine(name: string, { mode, outcome, die }: Effect, d20: Mode): string {
  if (outcome === 'cancelled') return text(`${mode}.cancelled`, { name });
  if (die) return text(`${mode}.dialog.on.${die}`, { name });
  if (outcome === 'applied') return text(`${mode}.dialog.removed`, { name });
  return text(`${mode}.dialog.${d20 === mode ? 'elsewhere' : 'unplaced'}`, { name });
}

function paragraph(content: string): HTMLElement {
  const line = document.createElement('p');
  line.textContent = content;
  return line;
}

/** Une case cochée d'avance ; décochée, sa source ne fait plus rien au jet. */
function toggle(className: string, label: string, choice: { off?: boolean }) {
  const line = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  // Sans nom : le formulaire du système ne la lit pas.
  box.className = className;
  box.checked = !choice.off;
  box.addEventListener('change', (event) => {
    event.stopPropagation();
    choice.off = !box.checked;
  });
  line.append(box, ` ${label}`);
  return line;
}

function showNote(element: HTMLElement, state: RollState, modes: Modes): void {
  const note = document.createElement('div');
  note.className = 'cac-roll-note';
  for (const source of state.sources) {
    const { name, effect, opportunity, complication, bonus, penalty } = source;
    if (effect) note.append(paragraph(effectLine(name, effect, modes.d20)));
    if (opportunity) {
      const value = String(opportunity.value);
      note.append(toggle('cac-opportunity', text('opportunity', { name, value }), opportunity));
    }
    if (complication) {
      const value = String(complication.value);
      note.append(toggle('cac-complication', text('complication', { name, value }), complication));
    }
    if (bonus) {
      const value = String(bonus.value);
      note.append(toggle('cac-bonus', text('bonus', { name, value }), bonus));
    }
    if (penalty) {
      const value = String(penalty.value);
      note.append(toggle('cac-penalty', text('penalty.dialog', { name, value }), penalty));
    }
    const message = messageOf(source);
    if (message) note.append(paragraph(message));
  }
  element.querySelector('.cac-roll-note')?.remove();
  element.querySelector('fieldset')?.append(note);
}

/** Appelé à chaque affichage : la fenêtre se redessine quand le joueur change un champ. */
export function showInDialog(
  app: ConfigurationDialog,
  element: HTMLElement,
  state: RollState,
  initial: Modes,
): void {
  let modes = initial;
  writeModes(app, element, modes);
  showNote(element, state, modes);

  if (!state.sources.some(({ effect }) => effect)) return;
  // Après le gestionnaire du système, posé avant nous sur les mêmes dés : lui change le mode, nous suivons.
  for (const die of element.querySelectorAll('.dice-rolls .roll.die')) {
    die.addEventListener('mousedown', () => {
      modes = followClick(state, modes, readModes(app));
      writeModes(app, element, modes);
      showNote(element, state, modes);
    });
  }
}
