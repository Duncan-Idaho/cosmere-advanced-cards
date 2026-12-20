/** Ce que la fonction lit des documents du système (3.1.2), non couvert par les types de Foundry. */
export const SYSTEM_ID = 'cosmere-rpg';

export interface ReactionActor {
  uuid: string;
  name: string;
  isOwner: boolean;
  getMode(modality: string): unknown;
  system: {
    defenses: { cog: { value: number } };
    resources: { foc: { value: number } };
    skills?: { ath?: { rank?: number } };
  };
  items: Iterable<ReactionItem>;
  useItem(item: ReactionItem): Promise<unknown>;
  rollSkill(skill: string, options: object): Promise<unknown>;
  update(data: Record<string, number>): Promise<unknown>;
}

export interface ReactionItem {
  name: string;
  type: string;
  system: { id?: string; attack?: { type?: string } };
  parent?: { system?: { attack?: { type?: string } } } | null;
}

export interface ReactionMessage {
  isContentVisible: boolean;
  isAuthor: boolean;
  speaker: { scene?: string | null; token?: string | null };
  actorSource: ReactionActor | null;
  itemSource: ReactionItem | null;
  hasSkillTest: boolean;
  hasDamage: boolean;
  d20Rolls: { total?: number }[];
  damageRolls: { options: { damageType?: string } }[];
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

export interface CardTarget {
  uuid: string;
  name: string;
  def: { phy: number };
}

export function cardTargets(message: ReactionMessage): CardTarget[] {
  const targets = message.getFlag(SYSTEM_ID, 'message.targets');
  return Array.isArray(targets) ? (targets as CardTarget[]) : [];
}

export const actorFromUuid = (uuid: string) =>
  (globalThis as unknown as { fromUuidSync(uuid: string): ReactionActor | null }).fromUuidSync(
    uuid,
  );
