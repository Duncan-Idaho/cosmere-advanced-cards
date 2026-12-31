/** Ce que les cartes montrent : le choix de la compétence, puis l'avantage que le MJ accorde. */
import { actorFromUuid, cardButton } from '../../cards';
import { MODULE_ID } from '../../constants';
import { heldBy, heldId, testOf, toggle, type GainTest } from './advantage';
import { actionOf, chooseSkill, ROLLED_FLAG } from './choose';
import {
  cardTargets,
  SETTING,
  skillLabel,
  text,
  type SkillActor,
  type SkillMessage,
  type Target,
} from './system';

function chooseButton(message: SkillMessage): HTMLElement[] {
  if (!actionOf(message) || !message.actorSource?.isOwner) return [];
  if (!message.isAuthor && !game.user!.isGM) return [];
  const rolled = message.getFlag(MODULE_ID, ROLLED_FLAG) as { skill: string } | undefined;
  const label = rolled ? text('rolled', { skill: skillLabel(rolled.skill) }) : text('choose');
  const look = { className: 'cac-choose-skill', icon: 'fa-dice-d20', label };
  return [
    cardButton(SETTING, message, look, !rolled, async () => {
      await chooseSkill(message);
      return !message.getFlag(MODULE_ID, ROLLED_FLAG);
    }),
  ];
}

function advantageLine(
  message: SkillMessage,
  test: GainTest,
  actor: SkillActor,
  target: Target,
): HTMLElement[] {
  const { name } = target;
  const held = heldBy(actor).some(({ id }) => id === heldId(message, target));
  if (!game.user!.isGM) {
    if (!held || actor.type === 'adversary') return [];
    const line = document.createElement('p');
    line.className = 'cac-roll-source';
    line.textContent = text('held', { name });
    return [line];
  }
  const over = !held && !!test.granted?.includes(target.uuid);
  const label = text(held ? 'withdraw' : over ? 'over' : 'grant', { name });
  const look = {
    className: 'cac-gain-advantage',
    icon: held ? 'fa-rotate-left' : 'fa-angles-up',
    label,
  };
  const button = cardButton(SETTING, message, look, !over, async () => {
    await toggle(message, target);
    return true;
  });
  if (!held && !over) button.dataset.tooltip = text('tooltip', { skill: skillLabel(test.skill) });
  return [button];
}

function advantageLines(message: SkillMessage): HTMLElement[] {
  const test = testOf(message);
  const actor = test && actorFromUuid<SkillActor>(test.actor);
  if (!actor) return [];
  return cardTargets(message).flatMap((target) => advantageLine(message, test, actor, target));
}

export function showSkillAction(message: SkillMessage, html: HTMLElement): void {
  const card = html.querySelector('.chat-card');
  if (!card || !message.isContentVisible) return;
  const lines = [...chooseButton(message), ...advantageLines(message)];
  if (!lines.length) return;
  const bar = document.createElement('div');
  bar.className = 'cac-skill-action';
  bar.append(...lines);
  card.insertBefore(bar, card.querySelector(':scope > .chat-card-tray'));
}
