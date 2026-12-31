/** La fenêtre d'une infusion : la personne, l'objet ou le lieu. Fermée, rien n'est fait. */
import {
  choiceOf,
  entryOf,
  LOCATION,
  NAMED,
  peopleFor,
  text,
  type Choice,
  type Entry,
  type Person,
  type Place,
  type Search,
} from './places';

interface Dialog {
  wait(config: object): Promise<Entry | string | null | undefined>;
}

/** Une question à quelques boutons ; `null` : abandon. */
export async function askButton(
  title: string,
  question: string,
  buttons: readonly { action: string; label: string }[],
): Promise<string | null> {
  const line = document.createElement('p');
  line.textContent = question;
  const dialog = foundry.applications.api.DialogV2 as unknown as Dialog;
  const answer = await dialog.wait({
    window: { title },
    classes: ['cac-ask-window'],
    position: { width: 420 },
    content: line.outerHTML,
    buttons: buttons.map(({ action, label }, index) => ({
      action,
      label,
      default: index === 0,
      callback: () => action,
    })),
    rejectClose: false,
  });
  return typeof answer === 'string' ? answer : null;
}

function field(name: string, control: HTMLElement): HTMLElement {
  const group = document.createElement('div');
  group.className = `form-group cac-infuse-${name}`;
  const label = document.createElement('label');
  label.textContent = text(`ask.${name}`);
  group.append(label, control);
  return group;
}

function select(name: string, options: { value: string; label: string }[], chosen: string) {
  const element = document.createElement('select');
  element.name = name;
  fill(element, options, chosen);
  return element;
}

function fill(
  element: HTMLSelectElement,
  options: { value: string; label: string }[],
  chosen: string,
): void {
  element.replaceChildren(
    ...options.map(({ value, label }) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.toggleAttribute('selected', value === chosen);
      return option;
    }),
  );
}

const placesOf = (people: readonly Person[], uuid: string) =>
  people.find((person) => person.uuid === uuid)?.places ?? [];

function contentOf(people: readonly Person[], entry: Entry, points: number | null): string {
  const content = document.createElement('div');
  const name = document.createElement('input');
  name.type = 'text';
  name.name = 'name';
  name.setAttribute('value', entry.name);
  content.append(
    field(
      'person',
      select(
        'person',
        people.map(({ uuid, name: label }) => ({ value: uuid, label })),
        entry.person,
      ),
    ),
    field('place', select('place', placesOf(people, entry.person), entry.place)),
    field('name', name),
  );
  if (points !== null) {
    const paid = document.createElement('span');
    paid.textContent = String(points);
    content.append(field('points', paid));
  }
  return content.innerHTML;
}

const control = <T extends HTMLElement = HTMLSelectElement>(form: HTMLElement, name: string) =>
  form.querySelector<T>(`[name="${name}"]`)!;

export const readEntry = (form: HTMLElement): Entry => ({
  person: control(form, 'person').value,
  place: control(form, 'place').value,
  name: control<HTMLInputElement>(form, 'name').value,
});

/** Les objets suivent la personne ; le nom ne se montre que s'il sert. */
export function follow(form: HTMLElement, people: readonly Person[]): void {
  const show = () => {
    const { person, place } = readEntry(form);
    form.querySelector<HTMLElement>('.cac-infuse-place')!.hidden = person === LOCATION;
    form.querySelector<HTMLElement>('.cac-infuse-name')!.hidden =
      person !== LOCATION && place !== NAMED;
  };
  control(form, 'person').addEventListener('change', () => {
    const places = placesOf(people, readEntry(form).person);
    fill(control(form, 'place'), places, places[0]?.value ?? '');
    show();
  });
  control(form, 'place').addEventListener('change', show);
  show();
}

export interface Asked extends Search {
  /** Le nom de l'action. */
  item: string;
  points: number | null;
  /** Le choix déjà fait. */
  into?: Place | undefined;
}

/** Revient tant que le nom manque ; `null` : abandon. */
export async function askPlace(asked: Asked): Promise<Choice | null> {
  const { author, targets, points, item, into } = asked;
  const people = peopleFor(asked);
  if (!people.length) {
    ui.notifications!.warn(text('warnings.nowhere'));
    return null;
  }
  const dialog = foundry.applications.api.DialogV2 as unknown as Dialog;
  let entry = entryOf(into, author, people);
  for (;;) {
    const answer = await dialog.wait({
      window: { title: text('ask.title', { item }) },
      classes: ['cac-infuse-window'],
      position: { width: 420 },
      content: contentOf(people, entry, points),
      buttons: [
        {
          action: 'ok',
          label: text('ask.ok'),
          default: true,
          callback: (_: Event, { form }: { form: HTMLFormElement }) => readEntry(form),
        },
        { action: 'cancel', label: text('ask.cancel'), callback: () => 'cancel' },
      ],
      render: (_: Event, { element }: { element: HTMLElement }) => follow(element, people),
      rejectClose: false,
    });
    if (!answer || typeof answer !== 'object') return null;
    const choice = choiceOf(answer, author, targets);
    if (choice) return choice;
    entry = answer;
    ui.notifications!.warn(text('ask.empty'));
  }
}
