/**
 * Un jeton créé tombé à 0 santé (#171, règle `infusion.broken` du socle). En manuel, une carte et son bouton ; la fin
 * elle-même est dite par `turn.ts`, qui lit sa raison.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  gmIds,
  hasActiveGM,
  ownerIds,
  postCard,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, type RuleEvent, type RuleRequest } from '../../ces';
import { MODULE_ID } from '../../constants';
import { createdFor } from './figure';
import { isSecret, text, type InfusedActor } from './places';

export const BROKEN_FLAG = 'infusionBroken';
export const BROKEN = 'infusion.broken';

/** L'infusion que porte encore ce jeton. */
const infusionOf = (actor: CardActor) => {
  const id = createdFor(actor);
  return id === undefined ? null : ces().infusions.get(id);
};

/** Chez le MJ actif. */
export async function onBroken({ rule, phase, request, label }: RuleEvent): Promise<void> {
  if (rule !== BROKEN || phase !== 'due') return;
  const actor = actorFromUuid(request.actor);
  const infusion = actor && infusionOf(actor);
  if (!infusion) return;
  const author = actorFromUuid<InfusedActor>(infusion.author);
  await postCard(
    actor,
    cardContent('cac-infusion-card', [label]),
    author && !isSecret(author) ? ownerIds(author) : gmIds(),
    { [BROKEN_FLAG]: request },
  );
}

export function drawBroken(message: CardMessage, html: HTMLElement): void {
  const request = message.getFlag(MODULE_ID, BROKEN_FLAG) as RuleRequest | undefined;
  const body = request && message.isContentVisible && html.querySelector('.cac-infusion-card');
  if (!body) return;
  const actor = actorFromUuid<CardActor & { system?: { resources?: { hea?: { value: number } } } }>(
    request.actor,
  );
  // Parti avec elle, ou relevé depuis.
  const waits = !!actor && !!infusionOf(actor) && (actor.system?.resources?.hea?.value ?? 0) <= 0;
  if (actor && !actor.isOwner) return;
  body.append(
    cardButton(
      'infusions',
      message,
      { className: 'cac-infusion-break', icon: 'fa-burst', label: text('button.break') },
      waits,
      async () => {
        if (await ces().rules.run(request)) return false;
        ui.notifications!.warn(text(`warnings.${hasActiveGM() ? 'failed' : 'noGm'}`));
        return true;
      },
    ),
  );
}
