/** Ce que la fonction lit des documents du système (3.2.2), non couvert par les types de Foundry. */
import type { CardActor, CardMessage } from '../../cards';
import { MODULE_ID } from '../../constants';

export const SYSTEM_ID = 'cosmere-rpg';
export const SETTING = 'skillActions';

export interface SkillActor extends CardActor {
  system: { skills: Record<string, { rank: number; mod: { value: number } } | undefined> };
  rollSkill(skill: string, options: object): Promise<unknown>;
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

interface SkillItem {
  name: string;
  type: string;
  system: { id?: string; activation?: { type?: string } };
}

export interface SkillMessage extends CardMessage {
  isAuthor: boolean;
  actorSource: SkillActor | null;
  itemSource: SkillItem | null;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

export interface Target {
  uuid: string;
  name: string;
}

export function cardTargets(message: CardMessage): Target[] {
  const targets = message.getFlag(SYSTEM_ID, 'message.targets');
  return Array.isArray(targets) ? (targets as Target[]) : [];
}

export const skillLabel = (skill: string) => {
  const { COSMERE } = CONFIG as unknown as {
    COSMERE: { skills: Record<string, { label: string } | undefined> };
  };
  return game.i18n!.localize(COSMERE.skills[skill]?.label ?? skill);
};

export const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.skillActions.${key}`, data);
