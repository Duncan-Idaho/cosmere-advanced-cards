/** La carte d'une chute à 0 : son envoi, et ses boutons, dessinés d'après l'état du moment. */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import * as shardblade from '../shardblade-injury';
import { defeat, isDefeated } from './defeat';
import { gmIds, GM_ONLY_FLAG, hideFromPlayers, rollForGm } from './gm-only';
import {
  actorFromUuid,
  FALL_STATUSES,
  isNpc,
  SYSTEM_ID,
  type FallActor,
  type FallCard,
  type FallMessage,
  type FallStatus,
  type RecoveryCard,
} from './system';

export const CARD_FLAG = 'zeroHealth';
export const RECOVERY_FLAG = 'recovery';

const key = (name: string) => `${MODULE_ID}.zeroHealth.${name}`;
const text = (name: string, data?: Record<string, string>) =>
  data ? game.i18n!.format(key(name), data) : game.i18n!.localize(key(name));

/** Une carte : pour les propriétaires du personnage (le MJ possède tout), pour le MJ seul si c'est un PNJ. */
async function post(actor: FallActor, line: string, flags: object): Promise<void> {
  const content = document.createElement('div');
  content.className = 'chat-card cac-zero-health';
  const title = document.createElement('p');
  title.textContent = text(line, { name: actor.name });
  content.append(title);

  const users = (game as unknown as { users: Iterable<{ id: string }> }).users;
  const gmOnly = isNpc(actor);
  await ChatMessage.create({
    content: content.outerHTML,
    speaker: ChatMessage.getSpeaker({ actor: actor as unknown as Actor }),
    whisper: gmOnly
      ? gmIds()
      : [...users].filter((u) => actor.testUserPermission(u, 'OWNER')).map((u) => u.id),
    flags: { [MODULE_ID]: { ...flags, ...(gmOnly && { [GM_ONLY_FLAG]: true }) } },
  } as never);
}

export const postCard = (actor: FallActor, card: FallCard) =>
  post(actor, card.injuryOnly ? 'hit' : 'fallen', { [CARD_FLAG]: card });

export const postRecoveryCard = (actor: FallActor, card: RecoveryCard) =>
  post(actor, 'recovered', { [RECOVERY_FLAG]: card });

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

async function knockOut(actor: FallActor): Promise<void> {
  for (const status of missing(actor)) {
    await actor.toggleStatusEffect(status, { active: true });
  }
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

function button(
  message: FallMessage,
  { name, icon, label }: { name: string; icon: string; label: string },
  enabled: boolean,
  onClick: () => Promise<void>,
): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = `cac-${name}`;
  element.disabled = !enabled;
  const glyph = document.createElement('i');
  glyph.className = `fa-solid ${icon}`;
  element.append(glyph, ` ${label}`);
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même veto que les boutons du système (`rpg:src/system/documents/chat-message.ts:1162-1169`).
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call(`${SYSTEM_ID}.chatMessageInteract`, message, event) === false) return;
    element.disabled = true;
    onClick().catch((error: unknown) => {
      element.disabled = false;
      logFeatureError('zeroHealth', error);
    });
  });
  return element;
}

/** Le bouton de la petite carte ne sert qu'une fois : noté sur le personnage, comme les jets. */
const removedKey = (message: FallMessage) => `recoveries.${message.id}`;

const removable = (actor: FallActor, message: FallMessage, card: RecoveryCard) =>
  actor.system.resources.hea.value > 0 &&
  latest(actor, card) &&
  actor.statuses.has('unconscious') &&
  !actor.getFlag(MODULE_ID, removedKey(message));

/** *Prone* reste : se relever est un geste du personnage. */
async function wakeUp(message: FallMessage, actor: FallActor): Promise<void> {
  await actor.setFlag(MODULE_ID, removedKey(message), true);
  try {
    await actor.toggleStatusEffect('unconscious', { active: false });
  } catch (error) {
    await actor.unsetFlag(MODULE_ID, removedKey(message));
    throw error;
  }
}

function drawRecovery(
  message: FallMessage,
  section: Element,
  actor: FallActor,
  card: RecoveryCard,
) {
  const used = !!actor.getFlag(MODULE_ID, removedKey(message));
  section.append(
    button(
      message,
      {
        name: 'wake',
        icon: 'fa-bed',
        label: text(used ? 'unconsciousRemoved' : 'removeUnconscious'),
      },
      removable(actor, message, card),
      async () => {
        if (removable(actor, message, card)) await wakeUp(message, actor);
      },
    ),
  );
}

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
  const fall = message.getFlag(MODULE_ID, CARD_FLAG) as FallCard | undefined;
  const recovery = message.getFlag(MODULE_ID, RECOVERY_FLAG) as RecoveryCard | undefined;
  const flag = fall ?? recovery;
  const section = flag && message.isContentVisible && html.querySelector('.cac-zero-health');
  if (!flag || !section) return;
  const actor = actorFromUuid(flag.actor);
  if (!actor?.isOwner) return;
  if (recovery) return drawRecovery(message, section, actor, recovery);
  const card = fall!;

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
        async () => {
          if (fallen(actor, card)) await knockOut(actor);
        },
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
