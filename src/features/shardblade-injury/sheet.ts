/**
 * Le bouton de la fiche : à côté de celui du jet de blessure du système (`data-action="roll-injury"`, de la ressource
 * de santé). Les composants de la fiche se redessinent seuls en lançant un événement `render` (système 3.1.2,
 * `component-system/mixin.ts`) : le bouton est reposé à chaque fois.
 */
import { MODULE_ID } from '../../constants';
import { rollOrLog } from './roll';

export interface SheetApp {
  actor?: object;
  element: HTMLElement;
}

const CLASS = 'cac-shardblade-injury';

function addButtons({ actor, element }: SheetApp): void {
  if (!actor) return;
  for (const roll of element.querySelectorAll('[data-action="roll-injury"]')) {
    if (roll.nextElementSibling?.classList.contains(CLASS)) continue;
    const button = document.createElement('a');
    button.setAttribute('role', 'button');
    button.className = CLASS;
    button.dataset.tooltip = game.i18n!.localize(`${MODULE_ID}.shardbladeInjury.tooltip`);
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-gem';
    button.append(icon);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void rollOrLog(actor);
    });
    roll.after(button);
  }
}

/** `renderApplicationV2` : les fiches de personnage et de PNJ, une fois, puis à chaque redessin d'un composant. */
export function addSheetButton(app: SheetApp): void {
  if (!app.actor || !app.element?.querySelector?.('[data-action="roll-injury"]')) return;
  addButtons(app);
  if (app.element.dataset.cacShardblade) return;
  app.element.dataset.cacShardblade = 'true';
  // `render` ne remonte peut-être pas : la phase de capture le voit d'en haut.
  app.element.addEventListener('render', () => addButtons(app), true);
}
