/** Branche les jets en posture sur les hooks du système. Une erreur est journalisée et n'empêche pas le jet. */
import { logFeatureError } from '../log';
import {
  onPreAttackDialog,
  onPreRoll,
  onRenderDialog,
  type AttackOptions,
  type D20,
  type RollConfig,
} from './rolls';

type RollingActor = NonNullable<RollConfig['actor']>;
type Source = { actor?: RollingActor | null };

/** Sans valeur de retour : un `false` abandonnerait le jet. */
function guarded<Args extends unknown[]>(
  isActive: () => boolean,
  callback: (...args: Args) => void,
) {
  return (...args: Args): void => {
    try {
      if (isActive()) callback(...args);
    } catch (error) {
      logFeatureError('stances', error);
    }
  };
}

export function registerRollHooks(isActive: () => boolean): void {
  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };

  hooks.on(
    'cosmere-rpg.preSkillRoll',
    guarded(isActive, (roll: D20, _source: unknown, config: RollConfig) => {
      // Un jet de compétence n'a pas de source : l'acteur est celui qui parle.
      const speaker = config.messageData?.speaker;
      const { getSpeakerActor } = ChatMessage as unknown as {
        getSpeakerActor(speaker: unknown): RollingActor | null;
      };
      onPreRoll(roll, speaker ? getSpeakerActor.call(ChatMessage, speaker) : null, config);
    }),
  );
  for (const hook of ['cosmere-rpg.preItemRoll', 'cosmere-rpg.preAttackRoll']) {
    hooks.on(
      hook,
      guarded(isActive, (roll: D20, source: Source, config: RollConfig) => {
        onPreRoll(roll, config.actor ?? source.actor ?? null, config);
      }),
    );
  }
  hooks.on(
    'cosmere-rpg.preAttackRollConfiguration',
    guarded(isActive, (options: AttackOptions, item: Source) => {
      onPreAttackDialog(options, item, options.actor ?? item.actor ?? null);
    }),
  );
  hooks.on('renderApplicationV2', guarded(isActive, onRenderDialog));
}
