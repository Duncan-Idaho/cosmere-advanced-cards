/**
 * Applique un gain ou une perte de focus comme les boutons du système 3.1.2 (`chat-message.ts:998-1072`) : mêmes
 * jetons (`applyButtonsTo`, d'après `getApplyTargets`, `utils/generic.ts:247`), même hook d'interaction, même fenêtre de
 * modificateur (réglage ou touche). Rien de tout cela n'est exposé par le système : on en relit les réglages.
 */
import { MODULE_ID } from '../../constants';

const SYSTEM = 'cosmere-rpg';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-rpg.applyButtonsTo': number;
    'cosmere-rpg.skipDamageModDialogByDefault': boolean;
  }
}

/** Valeurs de `applyButtonsTo` (`TargetingOptions`, `settings.ts:74`). */
const enum ApplyTo {
  Selected = 0,
  Targeted = 1,
  Both = 2,
  PreferSelected = 3,
  PreferTargeted = 4,
}

interface FocusActor {
  isOwner: boolean;
  system: { resources: { foc: { value: number; max: { value: number } } } };
  update(data: Record<string, number>): Promise<unknown>;
}

function applyTokens(): { actor: unknown }[] {
  const mode = game.settings!.get(SYSTEM, 'applyButtonsTo');
  const selected = [...(canvas?.tokens?.controlled ?? [])] as { actor: unknown }[];
  const targeted = [...game.user!.targets] as unknown as { actor: unknown }[];
  switch (mode) {
    case ApplyTo.Targeted:
      return targeted;
    case ApplyTo.Both:
      return [...new Set([...selected, ...targeted])];
    case ApplyTo.PreferSelected:
      return selected.length ? selected : targeted;
    case ApplyTo.PreferTargeted:
      return targeted.length ? targeted : selected;
    case ApplyTo.Selected:
    default:
      return selected;
  }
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
    ui.notifications!.warn(game.i18n!.localize(`${MODULE_ID}.focusButtons.noToken`));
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
