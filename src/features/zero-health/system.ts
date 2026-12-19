/** Ce que la fonction lit des documents du système (3.1.2), non couvert par les types de Foundry. */
export const SYSTEM_ID = 'cosmere-rpg';

/** États posés par « Unconscious » (`Status.Unconscious` et `Status.Prone` du système). */
export const FALL_STATUSES = ['unconscious', 'prone'] as const;
export type FallStatus = (typeof FALL_STATUSES)[number];

/** Les seuls acteurs qui tombent à 0 : le personnage joueur et le PNJ (`adversary`). */
export const canFall = (actor: FallActor) => actor.type === 'character' || isNpc(actor);
export const isNpc = (actor: FallActor) => actor.type === 'adversary';

export interface FallActor {
  id: string;
  uuid: string;
  /** Acteur synthétique d'un jeton non lié. */
  isToken: boolean;
  token?: { id: string } | null;
  name: string;
  type: string;
  isOwner: boolean;
  statuses: Set<string>;
  system: {
    resources: { hea: { value: number } };
    immunities?: { condition?: Partial<Record<FallStatus, boolean>> };
  };
  testUserPermission(user: unknown, permission: 'OWNER'): boolean;
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  unsetFlag(scope: string, key: string): Promise<unknown>;
  toggleStatusEffect(id: string, options: { active: boolean }): Promise<unknown>;
  rollInjury(): Promise<unknown>;
}

/** Ce que la carte retient du passage à 0 (flag `zeroHealth` du message). */
export interface FallCard {
  actor: string;
  /** La chute en cause : une chute plus récente du personnage désactive la carte. */
  fall: string | null;
  /** Dégât reçu à 0 : la carte ne propose que le jet de blessure. */
  injuryOnly: boolean;
}

/** Ce que retient la carte du retour au-dessus de 0 (flag `recovery` du message). */
export interface RecoveryCard {
  actor: string;
  /** La chute dont le personnage se relève : une chute plus récente désactive la carte. */
  fall: string | null;
}

export interface FallMessage {
  id: string;
  isContentVisible: boolean;
  getFlag(scope: string, key: string): unknown;
}

export const actorFromUuid = (uuid: string) =>
  (globalThis as unknown as { fromUuidSync(uuid: string): FallActor | null }).fromUuidSync(uuid);
