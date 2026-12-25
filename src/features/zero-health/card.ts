/** La carte d'une chute à 0 : son envoi, et ses boutons, dessinés d'après l'état du moment. */
import { cardButton, cardContent, hasActiveGM, ownerIds, postCard as post } from '../../cards';
import { ces } from '../../ces';
import { MODULE_ID } from '../../constants';
import * as shardblade from '../shardblade-injury';
import { defeat, isDefeated } from './defeat';
import { GM_ONLY_FLAG, hideFromPlayers, rollForGm } from './gm-only';
import {
  actorFromUuid,
  FALL_STATUSES,
  isNpc,
  type FallActor,
  type FallCard,
  type FallMessage,
  type FallStatus,
} from './system';

export const CARD_FLAG = 'zeroHealth';

const key = (name: string) => `${MODULE_ID}.zeroHealth.${name}`;
const text = (name: string, data?: Record<string, string>) =>
  data ? game.i18n!.format(key(name), data) : game.i18n!.localize(key(name));

/** Une carte : pour les propriétaires du personnage (le MJ possède tout), pour le MJ seul si c'est un PNJ. */
export const postCard = (actor: FallActor, card: FallCard) =>
  post(
    actor,
    cardContent('cac-zero-health', [
      text(card.injuryOnly ? 'hit' : 'fallen', { name: actor.name }),
    ]),
    ownerIds(actor),
    { [CARD_FLAG]: card, ...(isNpc(actor) && { [GM_ONLY_FLAG]: true }) },
  );

/** La chute de la carte est toujours la dernière du personnage. */
const latest = (actor: FallActor, { fall }: { fall: string | null }) =>
  ((actor.getFlag(MODULE_ID, 'fall') as string | undefined) ?? null) === fall;

const fallen = (actor: FallActor, card: FallCard) =>
  actor.system.resources.hea.value <= 0 && latest(actor, card);

const immune = (actor: FallActor, status: FallStatus) =>
  !!actor.system.immunities?.condition?.[status];

const missing = (actor: FallActor) =>
  FALL_STATUSES.filter((status) => !actor.statuses.has(status) && !immune(actor, status));

/** Les jets déjà faits sont notés sur le personnage : son propriétaire ne peut pas modifier la carte d'un autre. */
const rolledKey = (message: FallMessage) => `injuryRolls.${message.id}`;

/**
 * La règle du socle, quel que soit son mode ; vrai : le bouton peut resservir. Le socle 1.0.0 la fait jouer par le MJ
 * actif : sans lui, les mêmes états sont posés d'ici, avec les droits de qui clique (demande de l'humain, #137).
 */
async function knockOut(actor: FallActor): Promise<boolean> {
  await ces().rules.run({ rule: 'health.zero', actor: actor.uuid, data: {} });
  if (hasActiveGM()) return false;
  const reason = { rule: MODULE_ID, label: text('unconscious') };
  for (const status of missing(actor)) await ces().states.apply(actor, status, { reason });
  return missing(actor).length > 0;
}

async function rollInjury(
  message: FallMessage,
  actor: FallActor,
  roll: () => Promise<unknown> = () => actor.rollInjury(),
): Promise<void> {
  if (actor.getFlag(MODULE_ID, rolledKey(message))) return;
  // Noté avant le jet : l'autre personne qui voit la carte trouve son bouton désactivé.
  await actor.setFlag(MODULE_ID, rolledKey(message), true);
  try {
    if (isNpc(actor)) await rollForGm(actor, roll);
    else await roll();
  } catch (error) {
    await actor.unsetFlag(MODULE_ID, rolledKey(message));
    throw error;
  }
}

const button = (
  message: FallMessage,
  { name, icon, label }: { name: string; icon: string; label: string },
  enabled: boolean,
  onClick: () => Promise<boolean | void>,
) => cardButton('zeroHealth', message, { className: `cac-${name}`, icon, label }, enabled, onClick);

/** Ce qui est déjà vrai du personnage, posé par la carte ou à la main. */
function statusLines(actor: FallActor): HTMLElement[] {
  const lines = FALL_STATUSES.flatMap((status) => {
    const state = actor.statuses.has(status) ? 'present' : immune(actor, status) ? 'immune' : null;
    return state ? [`${state}.${status}`] : [];
  });
  if (isNpc(actor) && isDefeated(actor)) lines.unshift('present.defeated');
  return lines.map((name) => {
    const line = document.createElement('p');
    line.className = 'cac-zero-health-status';
    line.textContent = text(name);
    return line;
  });
}

export function drawCard(message: FallMessage, html: HTMLElement): void {
  if (hideFromPlayers(message, html)) return;
  const card = message.getFlag(MODULE_ID, CARD_FLAG) as FallCard | undefined;
  const section = card && message.isContentVisible && html.querySelector('.cac-zero-health');
  if (!card || !section) return;
  const actor = actorFromUuid(card.actor);
  if (!actor?.isOwner) return;

  const active = fallen(actor, card);
  if (!card.injuryOnly) {
    section.append(...statusLines(actor));
    if (isNpc(actor)) {
      section.append(
        button(
          message,
          { name: 'defeated', icon: 'fa-skull', label: text('defeated') },
          active && !isDefeated(actor),
          async () => {
            if (fallen(actor, card)) await defeat(actor);
          },
        ),
      );
    }
    section.append(
      button(
        message,
        { name: 'unconscious', icon: 'fa-bed', label: text('unconscious') },
        active && missing(actor).length > 0,
        async () => (fallen(actor, card) ? knockOut(actor) : false),
      ),
    );
  }
  const rolled = !!actor.getFlag(MODULE_ID, rolledKey(message));
  section.append(
    button(
      message,
      { name: 'injury', icon: 'fa-user-injured', label: text(rolled ? 'injuryRolled' : 'injury') },
      active && !rolled,
      // Le bouton dessiné peut dater (carte ancienne, non redessinée) : la chute est revérifiée au clic.
      async () => {
        if (fallen(actor, card)) await rollInjury(message, actor);
      },
    ),
  );
  // Un seul jet par carte : le second bouton se grise avec le premier.
  if (shardblade.isActive()) {
    section.append(
      button(
        message,
        { name: 'injury-shardblade', icon: 'fa-gem', label: text('injuryShardblade') },
        active && !rolled,
        async () => {
          if (fallen(actor, card)) {
            await rollInjury(message, actor, () => shardblade.rollShardbladeInjury(actor));
          }
        },
      ),
    );
  }
}
