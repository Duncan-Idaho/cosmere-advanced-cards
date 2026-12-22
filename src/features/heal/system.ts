/** Ce que la fonction lit des documents du système (3.1.2), non couvert par les types de Foundry. */
import type { HealKind } from './rules';

export const SYSTEM_ID = 'cosmere-rpg';

/** `system.id` de l'action du compendium du module. */
export const TREAT_ID = 'cac-treat-medicine';
/** `system.id` de l'action portée par le talent *Field Medicine* du système. */
export const FIELD_MEDICINE_ID = 'field-medicine';
/** `system.id` du talent *Resuscitation* du système. */
export const RESUSCITATION_ID = 'resuscitation';
/** `system.id` du pack qu'on glisse sur un personnage pour lui donner les actions de base. */
export const BASIC_ACTIONS_PACK_ID = 'basic-actions-pack';

export interface SystemActor {
  uuid: string;
  name: string;
  isOwner: boolean;
  statuses: Set<string>;
  system: {
    skills: { med?: { rank: number } };
    recovery?: { die: { value: string } };
    injuries?: { value: number };
  };
  actions: SystemItem[];
  items?: Iterable<SystemItem>;
  applyDamage(
    damage: { amount: number; type: string }[],
    options?: { originatingItem?: SystemItem },
  ): Promise<unknown>;
  createEmbeddedDocuments(type: 'Item', data: object[]): Promise<unknown>;
}

/** Ce que le jet de *Resuscitation* retient : son DD, et si une cible visée était *Dead*. */
export interface Resuscitation {
  dc: number;
  dead?: boolean;
}

export interface SystemItem {
  uuid: string;
  type: string;
  name: string;
  actor?: SystemActor | null;
  parent?: unknown;
  system: { id?: string };
  toObject(): object;
  updateSource(changes: object): void;
}

export function healKind(item: SystemItem | null | undefined): HealKind | null {
  if (item?.type !== 'action') return null;
  if (item.system.id === TREAT_ID) return 'treat';
  if (item.system.id === FIELD_MEDICINE_ID) return 'field';
  return null;
}

export const medicineRank = (actor: SystemActor) => actor.system.skills.med?.rank ?? 0;

/** Le soigneur a le talent *Resuscitation*. */
export const knowsResuscitation = (actor: SystemActor) =>
  [...(actor.items ?? [])].some(
    (item) => item.type === 'talent' && item.system.id === RESUSCITATION_ID,
  );
