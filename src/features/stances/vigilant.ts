/**
 * Vigilant (#38) : *Dodge* et *Reactive Strike* coûtent 1 focus de moins, et quitter Vigilant pour une autre posture est
 * signalé comme gratuit. Le décompte de l'action dans Advanced Encounters n'est pas ici.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { currentStance, MODALITY, STANCES, type StanceActor } from './stance';

const VIGILANT = 'vigilant-stance';
const REDUCED = ['dodge', 'reactive_strike'];
const LEFT_VIGILANT = 'cacLeftVigilant';

export interface Consumption {
  type: string;
  resource?: string;
  value: { min: number; max: number };
  clone(data: { value: { min: number; max: number } }): Consumption;
}

export interface ConsumingItem {
  actor?: Pick<StanceActor, 'getMode'> | null;
  system: { id?: string; activation?: { consumption?: Consumption[] } };
}

/**
 * Au `preUseItem`, juste avant que le système n'ouvre sa fenêtre de consommation (`item.ts:1303` du système 3.1.2).
 * La fenêtre copie les coûts dès sa construction (`item-consume.ts`), dans la suite synchrone de ce hook : la liste
 * réduite ne reste sur l'objet que jusqu'à la microtâche suivante. Rien n'est enregistré, et aucune fiche ne peut la
 * lire entre-temps.
 */
export function reduceFocusCost(
  item: ConsumingItem,
  actor: Pick<StanceActor, 'getMode'> | null | undefined = item.actor,
): void {
  const { activation, id } = item.system;
  const consumption = activation?.consumption;
  if (!consumption || !id || !REDUCED.includes(id)) return;
  if (!actor || currentStance(actor) !== VIGILANT) return;

  const index = consumption.findIndex(
    (entry) => entry.type === 'resource' && entry.resource === 'foc' && entry.value.min > 0,
  );
  if (index < 0) return;

  const reduced = [...consumption];
  const entry = consumption[index]!;
  const { min, max } = entry.value;
  // Un maximum de -1 veut dire « sans limite ».
  reduced[index] = entry.clone({ value: { min: min - 1, max: max < 0 ? max : max - 1 } });
  activation.consumption = reduced;
  queueMicrotask(() => {
    activation.consumption = consumption;
  });
}

/** La fenêtre de consommation du système : ses coûts copiés et l'objet d'origine. */
export interface ConsumeDialog {
  item: ConsumingItem & { actor?: { name: string | null } | null };
  consumeData: Consumption[];
}

/** Dit la raison dans la fenêtre quand elle montre moins que le coût de l'objet. */
export function explainReducedCost(dialog: ConsumeDialog, element: HTMLElement): void {
  const consumption = dialog.item.system.activation?.consumption ?? [];
  const reduced = dialog.consumeData.some(
    (entry, index) => entry.value.min < (consumption[index]?.value.min ?? 0),
  );
  const form = element.querySelector('form');
  if (!reduced || !form || form.querySelector('.cac-vigilant-note')) return;

  const note = element.ownerDocument.createElement('p');
  note.className = 'cac-vigilant-note';
  note.textContent = game.i18n!.format(`${MODULE_ID}.stances.vigilant.reason`, {
    name: dialog.item.actor?.name ?? '',
  });
  form.prepend(note);
}

interface ModeChanges {
  flags?: { 'cosmere-rpg'?: { mode?: Record<string, unknown> } };
}

/** Au `preUpdateActor`, tant que l'ancienne posture est lisible : marque l'abandon de Vigilant pour une autre. */
export function markLeavingVigilant(
  actor: Pick<StanceActor, 'getMode'>,
  changes: ModeChanges,
  options: Record<string, unknown>,
): void {
  const next = changes.flags?.['cosmere-rpg']?.mode?.[MODALITY];
  if (next === VIGILANT || !STANCES.some((stance) => stance === next)) return;
  if (currentStance(actor) === VIGILANT) options[LEFT_VIGILANT] = true;
}

/** Au `updateActor`, chez le seul client qui a changé la posture. */
export function announceFreeChange(
  actor: { name: string | null },
  options: Record<string, unknown>,
  userId: string,
): void {
  if (!options[LEFT_VIGILANT] || userId !== game.user!.id) return;
  const text = game.i18n!.format(`${MODULE_ID}.stances.vigilant.freeChange`, {
    name: foundry.utils.escapeHTML(actor.name ?? ''),
  });
  ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: actor as never }),
    content: `<p>${text}</p>`,
  }).catch((error: unknown) => logFeatureError('stances', error));
}
