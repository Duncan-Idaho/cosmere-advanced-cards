/**
 * Rappel « Reprendre conscience » (décision de l'humain, #137) : à la fin du tour d'un personnage joueur Unconscious, une
 * carte pour lui et le MJ, dont le bouton utilise l'action du socle.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  followActors,
  ownerIds,
  postCard,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, onCes, type TurnEvent } from '../../ces';
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';

const SETTING = 'regainConsciousness';
const FLAG = 'regainConsciousness';
const STATUS = 'unconscious';
const ACTION_ID = 'ces-regain-consciousness';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.regainConsciousness': boolean;
  }
}

interface Fallen extends CardActor {
  items: Iterable<{ system: { id?: string } }>;
  useItem(item: object): Promise<unknown>;
}

const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.regainConsciousness.${key}`, data);

/** Chez le MJ actif, une fois l'étape réglée. */
export async function remind({ step, actor: uuid }: TurnEvent): Promise<void> {
  if (step !== 'turnEnd' || !uuid) return;
  const actor = actorFromUuid<Fallen>(uuid);
  if (actor?.type !== 'character' || !ces().states.has(actor, STATUS)) return;
  const content = cardContent('cac-rule-card', [text('reminder', { name: actor.name })]);
  await postCard(actor, content, ownerIds(actor), { [FLAG]: { actor: uuid } });
}

async function regain(actor: Fallen): Promise<void> {
  const { states } = ces();
  if (!states.has(actor, STATUS)) return;
  const action = [...actor.items].find(({ system }) => system.id === ACTION_ID);
  if (action) {
    await actor.useItem(action);
    return;
  }
  // Un personnage qui n'a pas l'action (elle s'ajoute par le socle) : ce qu'elle fait, sans sa carte.
  const reason = { rule: MODULE_ID, label: text('button') };
  const result = await states.remove(actor, STATUS, { reason });
  if (!result.ok) ui.notifications!.warn(text('refused', { name: actor.name }));
}

export function register(): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  onCes('turn', (event) => {
    if (isActive()) remind(event).catch((error: unknown) => logFeatureError(SETTING, error));
  });
  followActors([FLAG], isActive);
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(rendered: ChatMessage, html: HTMLElement): void {
  const message = rendered as unknown as CardMessage;
  const flag = message.getFlag(MODULE_ID, FLAG) as { actor: string } | undefined;
  const section = flag && message.isContentVisible && html.querySelector('.cac-rule-card');
  const actor = section && actorFromUuid<Fallen>(flag.actor);
  if (!actor || !actor.isOwner) return;
  section.append(
    cardButton(
      SETTING,
      message,
      { className: 'cac-regain', icon: 'fa-eye', label: text('button') },
      ces().states.has(actor, STATUS),
      async () => {
        await regain(actor);
        return ces().states.has(actor, STATUS);
      },
    ),
  );
}
