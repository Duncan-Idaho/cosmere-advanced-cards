/**
 * Applique un gain ou une perte de focus comme les boutons du système 3.2.1 (`chat-message.ts:996-1070`) : mêmes
 * jetons (`applyButtonsTo`, d'après `getApplyTargets`, `utils/generic.ts:262`), même hook d'interaction, même fenêtre de
 * modificateur (réglage ou touche). Rien de tout cela n'est exposé par le système : on en relit les réglages.
 */
import { applyMode, applyTargets, type ApplyMode } from '../../apply-targets';
import { MODULE_ID } from '../../constants';

const SYSTEM = 'cosmere-rpg';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-rpg.applyButtonsTo': number | string;
    'cosmere-rpg.skipDamageModDialogByDefault': boolean;
  }
}

interface FocusActor {
  isOwner: boolean;
  system: { resources: { foc: { value: number; max: { value: number } } } };
  update(data: Record<string, number>): Promise<unknown>;
}

/** À qui vont les boutons, selon le réglage du système. */
export function focusMode(): ApplyMode {
  return applyMode(game.settings!.get(SYSTEM, 'applyButtonsTo'));
}

function applyTokens(): { actor: unknown }[] {
  return applyTargets<{ actor: unknown }>(
    game.settings!.get(SYSTEM, 'applyButtonsTo'),
    (canvas?.tokens?.controlled ?? []) as { actor: unknown }[],
    [...game.user!.targets] as unknown as { actor: unknown }[],
  );
}

/**
 * La touche est-elle tenue pendant ce clic ? `downKeys` ne suffit pas : Foundry le vide quand un bouton prend le focus
 * (`keyboard-manager.mjs`, `_onFocusIn`), donc au clic lui-même. Les modificateurs sont alors lus sur le clic.
 */
function isHeld(key: string, click: MouseEvent): boolean {
  if (game.keyboard!.downKeys.has(key)) return true;
  if (key.startsWith('Alt')) return click.altKey;
  if (key.startsWith('Shift')) return click.shiftKey;
  if (key.startsWith('Control')) return click.ctrlKey;
  if (key.startsWith('Os') || key.startsWith('Meta')) return click.metaKey;
  return false;
}

function wantsModifier(click: MouseEvent): boolean {
  if (!game.settings!.get(SYSTEM, 'skipDamageModDialogByDefault')) return true;
  const bindings = game.keybindings!.get(SYSTEM, 'skipDialogDefault') ?? [];
  return bindings.some((binding) => isHeld(binding.key, click));
}

/** Le modificateur saisi, ou `null` si la fenêtre est fermée. */
async function askModifier(): Promise<number | null> {
  const key = `${MODULE_ID}.focusButtons.dialog`;
  // Les types ne connaissent pas cette forme d'appel.
  const dialog = foundry.applications.api.DialogV2 as unknown as {
    prompt(config: object): Promise<number | null>;
  };
  return dialog.prompt({
    window: { title: `${key}.title` },
    content: `<div class="form-group"><label>${game.i18n!.localize(`${key}.modifier`)}</label>
      <div class="form-fields"><input name="modifier" type="number" step="1" placeholder="+0" autofocus></div></div>`,
    ok: {
      callback: (_event: Event, button: HTMLButtonElement) => {
        const input = button.form!.elements.namedItem('modifier') as HTMLInputElement;
        return input.valueAsNumber || 0;
      },
    },
  });
}

/** Ajoute `delta` au focus des acteurs désignés, entre 0 et leur maximum ; le modificateur s'ajoute au montant. */
export async function applyFocus(delta: number, click: MouseEvent): Promise<void> {
  const actors = applyTokens()
    .map((token) => token.actor as FocusActor | null)
    .filter((actor) => actor !== null);
  if (!actors.length) {
    ui.notifications!.warn(game.i18n!.localize(`${MODULE_ID}.focusButtons.noToken.${focusMode()}`));
    return;
  }
  const owned = actors.filter((actor) => actor.isOwner);
  if (owned.length < actors.length) {
    ui.notifications!.warn(game.i18n!.localize(`${MODULE_ID}.focusButtons.notOwner`));
  }
  if (!owned.length) return;

  const modifier = wantsModifier(click) ? await askModifier() : 0;
  if (modifier === null) return;
  const change = Math.sign(delta) * (Math.abs(delta) + modifier);

  await Promise.all(
    owned.map((actor) => {
      const { value, max } = actor.system.resources.foc;
      const next = Math.min(Math.max(value + change, 0), max.value);
      return actor.update({ 'system.resources.foc.value': next });
    }),
  );
}
