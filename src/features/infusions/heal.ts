/**
 * Le soin d'une infusion au début du tour de qui la porte (#169, règle `infusion.heal` du socle). En manuel, une carte et
 * son bouton. En auto, rien : les cartes du système, que le socle poste, disent déjà le soin et sa valeur.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  hasActiveGM,
  ownerIds,
  postCard,
  type CardMessage,
} from '../../cards';
import { ces, CES_ID, type RuleEvent, type RuleRequest } from '../../ces';
import { MODULE_ID } from '../../constants';
import { text } from './places';

export const HEAL_FLAG = 'infusionHeal';
const RULE = 'infusion.heal';

/** Ce que porte la demande du socle (son `docs/api.md`, § 11). */
interface HealData {
  effect: string;
  round: number;
  speed: string | null;
  boss?: boolean;
}

interface HealingEffect {
  name: string;
  getFlag(scope: string, key: string): unknown;
}

const cardOf = (message: CardMessage) =>
  message.getFlag(MODULE_ID, HEAL_FLAG) as RuleRequest | undefined;

const dataOf = ({ data }: RuleRequest) => data as unknown as HealData;

const effectOf = (request: RuleRequest) =>
  (
    globalThis as unknown as { fromUuidSync(uuid: string, options: object): HealingEffect | null }
  ).fromUuidSync(dataOf(request).effect, { strict: false });

/** Ce tour, ou un suivant, a déjà soigné : le socle le note sur l'effet et ne rejouerait pas. */
function isHealed(effect: HealingEffect, request: RuleRequest): boolean {
  const last = effect.getFlag(CES_ID, 'healed') as
    { combat: string; round: number; speed: string | null } | undefined;
  const { round, speed, boss } = dataOf(request);
  if (!last || last.combat !== request.combat || last.round < round) return false;
  return last.round > round || !(boss && last.speed === 'fast' && speed === 'slow');
}

/** Un retour en arrière annonce de nouveau le même tour. */
const isSame = (a: RuleRequest, b: RuleRequest) =>
  a.combat === b.combat &&
  dataOf(a).effect === dataOf(b).effect &&
  dataOf(a).round === dataOf(b).round &&
  dataOf(a).speed === dataOf(b).speed;

/** Chez un seul client. */
export async function onHeal({ rule, phase, request }: RuleEvent): Promise<void> {
  if (rule !== RULE || phase !== 'due') return;
  const actor = actorFromUuid(request.actor);
  if (!actor) return;
  const { messages } = game as unknown as { messages: { contents: CardMessage[] } };
  const said = messages.contents.some((message) => {
    const card = cardOf(message);
    return card && isSame(card, request);
  });
  if (said) return;
  const effect = effectOf(request);
  // Le nom d'une infusion dit ses points, que l'auteur soit un adversaire ou non.
  const name = effect?.getFlag(CES_ID, 'infusion') ? text('heal.infusion') : (effect?.name ?? '');
  await postCard(
    actor,
    cardContent('cac-infusion-heal', [text('heal.title', { effect: name, name: actor.name })]),
    ownerIds(actor),
    { [HEAL_FLAG]: request },
  );
}

export function drawHeal(message: CardMessage, html: HTMLElement): void {
  const request = cardOf(message);
  const body = request && message.isContentVisible && html.querySelector('.cac-infusion-heal');
  if (!body || !actorFromUuid(request.actor)?.isOwner) return;
  const effect = effectOf(request);
  const healed = !!effect && isHealed(effect, request);
  if (healed || !effect) {
    const line = document.createElement('p');
    line.textContent = text(healed ? 'heal.done' : 'ended');
    body.append(line);
  }
  body.append(
    cardButton(
      'infusions',
      message,
      { className: 'cac-infusion-heal-run', icon: 'fa-heart-pulse', label: text('button.heal') },
      !!effect && !healed,
      async () => {
        const event = await ces().rules.run(request);
        if (event?.phase === 'done') return false;
        ui.notifications!.warn(text(`warnings.${hasActiveGM() ? 'failed' : 'noGm'}`));
        return true;
      },
    ),
  );
}
