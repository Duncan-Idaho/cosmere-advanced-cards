/** Le choix de la compétence : la liste, puis la fenêtre de jet du système. */
import { MODULE_ID } from '../../constants';
import { TEST_FLAG, type GainTest } from './advantage';
import { skillLabel, text, type SkillActor, type SkillMessage } from './system';

/** Sur la carte de l'action : la compétence jetée. */
export const ROLLED_FLAG = 'skillAction';

export type SkillAction = 'use_a_skill' | 'gain_advantage';
const ACTIONS: readonly string[] = ['use_a_skill', 'gain_advantage'];

/** L'action de la carte, ou `null`. Une version de l'action qui fait déjà son test n'a pas besoin de la liste. */
export function actionOf({ itemSource }: SkillMessage): SkillAction | null {
  if (itemSource?.type !== 'action' || itemSource.system.activation?.type === 'skill_test') {
    return null;
  }
  // Le contenu payant écrit ses identifiants avec des tirets.
  const id = itemSource.system.id?.replaceAll('-', '_') ?? '';
  return ACTIONS.includes(id) ? (id as SkillAction) : null;
}

const signed = (value: number) => (value < 0 ? `−${-value}` : `+${value}`);

/** Les compétences que montre la fiche (`rpg:src/system/applications/actor/components/skills-group.ts:106`). */
export function skillChoices(actor: SkillActor): { id: string; label: string }[] {
  const { skills } = (
    CONFIG as unknown as {
      COSMERE: { skills: Record<string, { hiddenUntilAcquired?: boolean }> };
    }
  ).COSMERE;
  return Object.entries(skills)
    .flatMap(([id, { hiddenUntilAcquired }]) => {
      const skill = actor.system.skills[id];
      if (!skill || (hiddenUntilAcquired && skill.rank < 1)) return [];
      return [{ id, name: skillLabel(id), modifier: signed(skill.mod.value) }];
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name, modifier }) => ({ id, label: `${name} ${modifier}` }));
}

async function askSkill(actor: SkillActor, title: string): Promise<string | null> {
  const dialog = foundry.applications.api.DialogV2 as unknown as {
    wait(config: object): Promise<string | null | undefined>;
  };
  const skill = await dialog.wait({
    window: { title: `${title} (${actor.name})` },
    classes: ['cac-skill-choice'],
    position: { width: 520 },
    content: `<p>${text('ask')}</p>`,
    buttons: skillChoices(actor).map(({ id, label }) => ({
      action: id,
      label,
      callback: () => id,
    })),
    rejectClose: false,
  });
  return skill ?? null;
}

/** Les cartes dont le choix est en cours : la liste ne s'ouvre pas deux fois. */
const choosing = new Set<string>();

/** Fermer la liste ou la fenêtre de jet ne change rien : le bouton de la carte reste. */
export async function chooseSkill(message: SkillMessage): Promise<void> {
  const action = actionOf(message);
  const actor = message.actorSource;
  if (!action || !actor?.isOwner || choosing.has(message.id)) return;
  choosing.add(message.id);
  try {
    const skill = await askSkill(actor, message.itemSource!.name);
    if (!skill) return;
    const test: GainTest = { actor: actor.uuid, skill };
    const flags = action === 'gain_advantage' ? { [MODULE_ID]: { [TEST_FLAG]: test } } : {};
    const roll = await actor.rollSkill(skill, { messageData: { flags } });
    if (roll) await message.setFlag(MODULE_ID, ROLLED_FLAG, { skill });
  } finally {
    choosing.delete(message.id);
  }
}
