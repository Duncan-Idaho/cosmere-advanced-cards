/** Les boutons ajoutés aux cartes : ceux des réactions sur une attaque, la perte de focus sur le test de Vine. */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { currentStance } from '../stances/stance';
import { loseFocus, reactiveStrike, VINE_FLAG, vineTest, type VineTest } from './actions';
import { reactionFor, type Attack, type Reach, type Reaction } from './attack';
import { reactionAvailable } from './encounters';
import {
  actorFromUuid,
  cardTargets,
  SYSTEM_ID,
  type CardTarget,
  type ReactionActor,
  type ReactionMessage,
} from './system';

const key = (name: string) => `${MODULE_ID}.stanceReactions.${name}`;

/** Le test d'attaque d'une carte, ou `null` : un test et des dégâts, qui ne soignent pas. */
export function attackOf(message: ReactionMessage): Attack | null {
  if (!message.hasSkillTest || !message.hasDamage) return null;
  if (message.damageRolls.some((roll) => roll.options.damageType === 'heal')) return null;
  const total = message.d20Rolls[0]?.total;
  if (total === undefined) return null;
  const item = message.itemSource;
  // La frappe d'une arme est une action contenue dans l'arme, qui porte le type d'attaque.
  const type = item?.parent?.system?.attack?.type ?? item?.system.attack?.type;
  return { total, reach: (type as Reach | undefined) ?? null };
}

function button(
  message: ReactionMessage,
  label: string,
  icon: string,
  onClick: () => Promise<void>,
): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'cac-reaction';
  const glyph = document.createElement('i');
  glyph.className = `fa-solid ${icon}`;
  element.append(glyph, ` ${label}`);
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même veto que les boutons du système (`rpg:src/system/documents/chat-message.ts:1162-1169`).
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call(`${SYSTEM_ID}.chatMessageInteract`, message, event) === false) return;
    // Un second clic pendant la fenêtre ouverte par le premier ne lance rien.
    element.disabled = true;
    onClick()
      .catch((error: unknown) => logFeatureError('stanceReactions', error))
      .finally(() => (element.disabled = false));
  });
  return element;
}

function reactionButton(
  message: ReactionMessage,
  target: CardTarget,
  actor: ReactionActor,
  reaction: Reaction,
): HTMLButtonElement {
  const data = { name: target.name };
  if (reaction.stance === 'ironstance') {
    const element = button(message, game.i18n!.format(key('iron'), data), 'fa-reply', () =>
      reactiveStrike(message, actor),
    );
    element.dataset.tooltip = game.i18n!.localize(key('tooltip.iron'));
    return element;
  }
  const label = reaction.grazedOnly ? 'vineGrazed' : 'vine';
  const element = button(message, game.i18n!.format(key(label), data), 'fa-reply', () =>
    vineTest(message, actor),
  );
  const tooltips = reaction.meleeUnknown ? ['vine', 'melee'] : ['vine'];
  element.dataset.tooltip = tooltips
    .map((name) => game.i18n!.localize(key(`tooltip.${name}`)))
    .join(' ');
  return element;
}

/** Un bouton par cible en posture que l'utilisateur possède (le MJ possède tout). */
function reactionButtons(message: ReactionMessage): HTMLButtonElement[] {
  const attack = attackOf(message);
  if (!attack) return [];
  return cardTargets(message).flatMap((target) => {
    const actor = actorFromUuid(target.uuid);
    if (!actor?.isOwner || actor.uuid === message.actorSource?.uuid) return [];
    const reaction = reactionFor(currentStance(actor), attack, target.def.phy);
    if (!reaction || !reactionAvailable(actor)) return [];
    return [reactionButton(message, target, actor, reaction)];
  });
}

/** Le test de Vine réussi que porte cette carte, ou `null`. */
function vineSuccess(message: ReactionMessage): VineTest | null {
  const test = message.getFlag(MODULE_ID, VINE_FLAG) as VineTest | undefined;
  const total = message.d20Rolls[0]?.total;
  return test && total !== undefined && total >= test.defense ? test : null;
}

/** De combien l'attaquant peut être repoussé : 5 ft par rang en Athlétisme. Le déplacement se fait à la main. */
function pushNote(message: ReactionMessage): HTMLParagraphElement | null {
  const test = vineSuccess(message);
  const actor = message.actorSource;
  if (!test || !actor) return null;
  const attacker = actorFromUuid(test.attacker);
  if (!attacker) return null;
  const ranks = actor.system.skills?.ath?.rank ?? 0;
  const note = document.createElement('p');
  note.className = 'cac-stance-card';
  note.textContent = game.i18n!.format(key('push'), {
    name: attacker.name,
    distance: String(ranks * 5),
    ranks: String(ranks),
  });
  return note;
}

/** La perte de focus, sur la carte d'un test de Vine réussi. */
function focusButtons(message: ReactionMessage): HTMLButtonElement[] {
  const test = vineSuccess(message);
  if (!test) return [];
  const attacker = actorFromUuid(test.attacker);
  // Le lanceur voit la proposition ; seul qui possède l'attaquant (le MJ) peut l'appliquer.
  if (!attacker || (!message.isAuthor && !attacker.isOwner)) return [];
  const label = game.i18n!.format(key(test.applied ? 'focusApplied' : 'focus'), {
    name: attacker.name,
  });
  const element = button(message, label, 'fa-eye', () => loseFocus(message, test, attacker));
  element.disabled = !!test.applied;
  return [element];
}

export function addReactionButtons(message: ReactionMessage, html: HTMLElement): void {
  const card = html.querySelector('.chat-card');
  if (!card || !message.isContentVisible) return;
  const buttons = [...reactionButtons(message), ...focusButtons(message)];
  const push = pushNote(message);
  if (!buttons.length && !push) return;
  const bar = document.createElement('div');
  bar.className = 'cac-reactions';
  bar.append(...buttons);
  if (push) bar.append(push);
  card.insertBefore(bar, card.querySelector(':scope > .chat-card-tray'));
}
