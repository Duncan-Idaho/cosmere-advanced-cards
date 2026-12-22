/** Branche les sources des jets sur les hooks du système. Une erreur est journalisée et n'empêche pas le jet. */
import { logFeatureError } from '../features/log';
import { raisesStakes } from './stakes';
import {
  onPreAttackDialog,
  onPreRoll,
  onRenderDialog,
  type AttackOptions,
  type D20,
  type RollConfig,
  type RollingActor,
  type RollItem,
} from './rolls';

export { installPenaltyFloor } from './penalty';
export { addStakesRule, type StakesRule } from './stakes';
export { showSources, type SourcesMessage } from './card';
export {
  addRollProvider,
  COLLECT_HOOK,
  imposeDisadvantage,
  type CollectedSource,
  type D20,
  type RollContext,
  type RollItem,
  type RollProvider,
  type RollSource,
} from './rolls';

type Source = { actor?: RollingActor | null };

/** Sans valeur de retour : un `false` abandonnerait le jet. */
function guarded<Args extends unknown[]>(callback: (...args: Args) => void) {
  return (...args: Args): void => {
    try {
      callback(...args);
    } catch (error) {
      logFeatureError('rollSources', error);
    }
  };
}

export function registerRollSources(): void {
  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => void): void;
  };

  hooks.on(
    'cosmere-rpg.preSkillRoll',
    guarded((roll: D20, _source: unknown, config: RollConfig) => {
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
      guarded((roll: D20, source: Source, config: RollConfig) => {
        const actor = config.actor ?? source.actor ?? null;
        onPreRoll(roll, actor, config, source as unknown as RollItem);
      }),
    );
  }
  hooks.on(
    'cosmere-rpg.preAttackRollConfiguration',
    guarded((options: AttackOptions, item: Source) => {
      // La fenêtre reprend `options.skillTest.plotDie` (`item.ts:1120`).
      if (raisesStakes(item)) (options.skillTest ??= {}).plotDie = true;
      onPreAttackDialog(options, item, options.actor ?? item.actor ?? null);
    }),
  );
  hooks.on(
    'cosmere-rpg.preItemRollConfiguration',
    guarded((config: { plotDie?: boolean }, item: unknown) => {
      // La fenêtre d'un test sans dégâts reprend `config.plotDie` (`dice/index.ts:138`).
      if (raisesStakes(item)) config.plotDie = true;
    }),
  );
  hooks.on('renderApplicationV2', guarded(onRenderDialog));
}
