/** La fenêtre qui demande quand l'état finit. Fermée, rien n'est posé. */
import { MODULE_ID } from '../../constants';
import type { End } from './ends';

interface Dialog {
  wait(config: object): Promise<string | null | undefined>;
}

const text = (key: string) => game.i18n!.localize(`${MODULE_ID}.stateDuration.${key}`);

function content(offered: readonly End[], suggested: End): string {
  const select = document.createElement('select');
  select.name = 'end';
  for (const end of offered) {
    const option = document.createElement('option');
    option.value = end;
    option.textContent = text(`end.${end}`);
    option.toggleAttribute('selected', end === suggested);
    select.append(option);
  }
  const label = document.createElement('label');
  label.textContent = text('ask.label');
  const group = document.createElement('div');
  group.className = 'form-group cac-ask-duration';
  group.append(label, select);
  return group.outerHTML;
}

export async function askEnd(
  title: string,
  offered: readonly End[],
  suggested: End,
): Promise<End | null> {
  const dialog = foundry.applications.api.DialogV2 as unknown as Dialog;
  const answer = await dialog.wait({
    window: { title },
    position: { width: 420 },
    content: content(offered, suggested),
    buttons: [
      {
        action: 'place',
        label: text('ask.place'),
        default: true,
        callback: (_event: Event, { form }: { form: HTMLFormElement }) =>
          form.querySelector<HTMLSelectElement>('[name="end"]')!.value,
      },
      { action: 'cancel', label: text('ask.cancel'), callback: () => 'cancel' },
    ],
    rejectClose: false,
  });
  return offered.find((end) => end === answer) ?? null;
}
