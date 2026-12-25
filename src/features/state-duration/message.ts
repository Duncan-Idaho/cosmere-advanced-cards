/**
 * La fin d'un état à durée, écrite dans le chat (le socle n'écrit aucune carte). L'annonce arrive chez tous les clients :
 * seul celui qui a fait l'écriture écrit.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  isBack,
  isHidden,
  ownerIds,
  postCard,
  statusLabel,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, type StateChange, type UndoToken } from '../../ces';
import { MODULE_ID } from '../../constants';

export const FLAG = 'stateEnd';
const CLASS = 'cac-state-end';

/** Ce que garde le message pour annuler, même après un rechargement. */
interface StateEnd {
  actor: string;
  undo: UndoToken | null;
}

const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.stateDuration.${key}`, data);

export function linesOf(change: StateChange, name: string): string[] {
  const status = statusLabel(change.status);
  const source = change.before?.origin?.name;
  const key = change.change === 'suspended' ? 'message.suspended' : 'message.removed';
  return [
    text(key, { status, name }),
    ...(change.isActive ? [text('message.stillActive', { status, name })] : []),
    ...(source && source !== name ? [text('message.source', { source })] : []),
  ];
}

export async function onStateChange(change: StateChange): Promise<void> {
  if (change.reason.rule !== 'duration' || change.user !== game.user!.id) return;
  const actor = actorFromUuid(change.actor);
  if (!actor) return;
  const card: StateEnd = { actor: change.actor, undo: change.undo };
  // Caché : ses propriétaires seuls le savent.
  const whisper = isHidden(change.actor) ? ownerIds(actor) : [];
  await postCard(actor, cardContent(CLASS, linesOf(change, actor.name)), whisper, { [FLAG]: card });
}

export function addUndoButton(setting: string, message: CardMessage, html: HTMLElement): void {
  const card = message.getFlag(MODULE_ID, FLAG) as StateEnd | undefined;
  const section = card && message.isContentVisible && html.querySelector(`.${CLASS}`);
  if (!section || !card.undo) return;
  const { undo } = card;
  const actor = actorFromUuid<CardActor>(card.actor);
  if (!actor?.isOwner) return;
  section.append(
    cardButton(
      setting,
      message,
      { className: 'cac-state-undo', icon: 'fa-rotate-left', label: text('message.undo') },
      !isBack(actor, undo),
      async () => void (await ces().states.restore(undo)),
    ),
  );
}
