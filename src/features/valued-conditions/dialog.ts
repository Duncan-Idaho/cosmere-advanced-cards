/**
 * La fenêtre d'un état à valeur (#121) : les champs de l'état, et quand l'acteur le porte déjà, la liste de ses effets à
 * retirer. Fermée ou annulée, rien ne change.
 */
import { MODULE_ID } from '../../constants';
import type { Input, ValuedStatus } from './effect';

export type Choice = { action: 'add'; input: Input } | { action: 'remove'; ids: string[] };

export interface ExistingEffect {
  id: string;
  name: string;
}

interface DialogButton {
  action: string;
  label: string;
  default?: boolean;
  callback: (event: Event, button: { form: HTMLFormElement }) => unknown;
}

interface Dialog {
  wait(config: object): Promise<Choice | 'cancel' | null | undefined>;
}

interface Named {
  label: string;
}

interface CosmereConfig {
  damageTypes: Record<string, Named>;
  attributes: Record<string, Named>;
}

const t = (key: string) => game.i18n!.localize(`${MODULE_ID}.valuedConditions.${key}`);

function field(label: string, control: HTMLElement): HTMLElement {
  const group = document.createElement('div');
  group.className = 'form-group';
  const title = document.createElement('label');
  title.textContent = t(label);
  group.append(title, control);
  return group;
}

function textInput(name: string, value: string, type = 'text'): HTMLInputElement {
  const input = document.createElement('input');
  input.type = type;
  input.name = name;
  input.setAttribute('value', value);
  return input;
}

function select(
  name: string,
  entries: [string, Named][],
  chosen: string | undefined,
): HTMLSelectElement {
  const element = document.createElement('select');
  element.name = name;
  for (const [id, { label }] of entries) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = game.i18n!.localize(label);
    option.toggleAttribute('selected', id === chosen);
    element.append(option);
  }
  return element;
}

function fields(status: ValuedStatus, input: Input): HTMLElement[] {
  const config = (CONFIG as unknown as { COSMERE: CosmereConfig }).COSMERE;
  if (status === 'afflicted') {
    const types = Object.entries(config.damageTypes).filter(([id]) => id !== 'heal');
    const formula = textInput('formula', input.formula ?? '1d4');
    return [
      field('damage', formula),
      field('damageType', select('damageType', types, input.damageType ?? 'vital')),
    ];
  }
  if (status === 'depleted') return [field('power', textInput('power', input.power ?? ''))];
  const amount = textInput('amount', input.amount ?? '1', 'number');
  amount.min = '1';
  amount.step = '1';
  const attributes = Object.entries(config.attributes);
  return [
    field('amount', amount),
    field('attribute', select('attribute', attributes, input.attribute)),
  ];
}

function readForm(form: HTMLFormElement): Input {
  const input: Record<string, string> = {};
  for (const element of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
    'input[name]:not([type="checkbox"]), select[name]',
  )) {
    input[element.name] = element.value;
  }
  return input;
}

const checked = (form: HTMLFormElement): string[] =>
  [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')].map(
    (box) => box.value,
  );

function existingList(existing: readonly ExistingEffect[]): HTMLElement {
  const list = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = t('current');
  list.append(legend);
  for (const effect of existing) {
    const label = document.createElement('label');
    label.className = 'checkbox';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = effect.id;
    // Un seul effet : le retirer ne demande que le bouton.
    box.toggleAttribute('checked', existing.length === 1);
    label.append(box, ` ${effect.name}`);
    list.append(label);
  }
  return list;
}

export async function askValue(
  title: string,
  status: ValuedStatus,
  existing: readonly ExistingEffect[],
  input: Input,
): Promise<Choice | null> {
  const content = document.createElement('div');
  content.className = `cac-valued-condition cac-valued-${status}`;
  if (existing.length) content.append(existingList(existing));
  content.append(...fields(status, input));

  const buttons: DialogButton[] = [
    {
      action: 'add',
      label: t('add'),
      default: true,
      callback: (_event, button) => ({ action: 'add', input: readForm(button.form) }),
    },
  ];
  if (existing.length) {
    buttons.push({
      action: 'remove',
      label: t('remove'),
      callback: (_event, button) => ({ action: 'remove', ids: checked(button.form) }),
    });
  }
  buttons.push({ action: 'cancel', label: t('cancel'), callback: () => 'cancel' });

  const dialog = foundry.applications.api.DialogV2 as unknown as Dialog;
  const choice = await dialog.wait({
    window: { title },
    position: { width: 400 },
    content: content.outerHTML,
    buttons,
    rejectClose: false,
  });
  return choice && choice !== 'cancel' ? choice : null;
}
