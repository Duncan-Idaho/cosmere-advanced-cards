/** La fenêtre qui demande le montant d'*Afflicted* que le texte du pouvoir ne dit pas. Fermée, rien n'est posé. */
import type { StateValues } from '../../ces';
import { MODULE_ID } from '../../constants';

type Value = StateValues['afflicted'];

interface Dialog {
  wait(config: object): Promise<Value | 'cancel' | null | undefined>;
}

const DAMAGE = /^(?:\d+d\d+(?:[+-]\d+)?|\d+)$/i;

const t = (key: string) => game.i18n!.localize(`${MODULE_ID}.afflicted.ask.${key}`);

function field(label: string, control: HTMLElement): HTMLElement {
  const group = document.createElement('div');
  group.className = 'form-group';
  const title = document.createElement('label');
  title.textContent = t(label);
  group.append(title, control);
  return group;
}

function content({ formula, damageType }: Value): string {
  const { damageTypes } = (
    CONFIG as unknown as { COSMERE: { damageTypes: Record<string, { label: string }> } }
  ).COSMERE;
  const amount = document.createElement('input');
  amount.type = 'text';
  amount.name = 'formula';
  amount.setAttribute('value', formula);
  const select = document.createElement('select');
  select.name = 'damageType';
  for (const [id, { label }] of Object.entries(damageTypes)) {
    if (id === 'heal') continue;
    const option = document.createElement('option');
    option.value = id;
    option.textContent = game.i18n!.localize(label);
    option.toggleAttribute('selected', id === damageType);
    select.append(option);
  }
  const body = document.createElement('div');
  body.className = 'cac-ask-afflicted';
  body.append(field('damage', amount), field('damageType', select));
  return body.outerHTML;
}

/** Revient tant que la saisie n'est pas un montant ; `null` : abandon. */
export async function askAfflicted(
  title: string,
  hint: Value = { formula: '', damageType: 'vital' },
): Promise<Value | null> {
  const dialog = foundry.applications.api.DialogV2 as unknown as Dialog;
  let value = hint;
  for (;;) {
    const answer = await dialog.wait({
      window: { title },
      position: { width: 400 },
      content: content(value),
      buttons: [
        {
          action: 'add',
          label: t('add'),
          default: true,
          callback: (_event: Event, { form }: { form: HTMLFormElement }): Value => ({
            formula: form.querySelector<HTMLInputElement>('[name="formula"]')!.value,
            damageType: form.querySelector<HTMLSelectElement>('[name="damageType"]')!.value,
          }),
        },
        { action: 'cancel', label: t('cancel'), callback: () => 'cancel' },
      ],
      rejectClose: false,
    });
    if (!answer || answer === 'cancel') return null;
    const formula = answer.formula.replace(/\s+/g, '');
    if (DAMAGE.test(formula)) return { ...answer, formula };
    value = answer;
    ui.notifications!.warn(t('invalid'));
  }
}
