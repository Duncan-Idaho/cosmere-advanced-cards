/**
 * *Use a Skill* et *Gain Advantage* (#189) : la liste des compétences s'ouvre à l'usage, et le MJ accorde sur la carte du
 * test l'avantage au prochain test contre la cible. Le total n'est pas comparé à la défense : le MJ juge (décision de
 * l'humain).
 */
import { followActors } from '../../cards';
import { MODULE_ID } from '../../constants';
import { addRollProvider, showSources, type SourcesMessage } from '../../roll-sources';
import { logFeatureError } from '../log';
import { advantageSources, clear, spend, TEST_FLAG } from './advantage';
import { showSkillAction } from './card';
import { chooseSkill } from './choose';
import { SETTING, type SkillMessage } from './system';

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.skillActions': boolean;
  }
}

const logged = (promise: Promise<unknown>) =>
  void promise.catch((error: unknown) => logFeatureError(SETTING, error));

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
  addRollProvider(SETTING, (context) => (isActive() ? advantageSources(context) : []));
  followActors([TEST_FLAG], isActive);

  const on = Hooks.on.bind(Hooks) as unknown as (
    hook: string,
    callback: (...args: never[]) => void,
  ) => void;
  on('createChatMessage', (message: SkillMessage, _options: object, user: string) => {
    if (user !== game.user!.id || !isActive()) return;
    logged(spend(message as never));
    logged(chooseSkill(message));
  });
  on('deleteCombat', (combat: Parameters<typeof clear>[0]) => {
    const { activeGM } = (game as unknown as { users: { activeGM?: { id: string } | null } }).users;
    if (activeGM?.id === game.user!.id) logged(clear(combat));
  });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

export function onRenderCard(message: ChatMessage, html: HTMLElement): void {
  showSkillAction(message as unknown as SkillMessage, html);
  showSources(SETTING, message as unknown as SourcesMessage, html);
}
