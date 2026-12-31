/**
 * L'avantage que *Gain Advantage* donne contre une cible : accordé par le MJ sur la carte du test, gardé sur le
 * personnage, dépensé par son prochain test contre elle avec une autre compétence.
 */
import { actorFromUuid } from '../../cards';
import { MODULE_ID } from '../../constants';
import type { RollContext, RollSource } from '../../roll-sources';
import { sourcesOf, type RollOptions } from '../../roll-sources/state';
import { text, type SkillActor, type SkillMessage, type Target } from './system';

/** Sur le personnage : les avantages qu'il lui reste. */
export const HELD_FLAG = 'gainedAdvantages';
/** Sur la carte du test. */
export const TEST_FLAG = 'gainAdvantage';

export interface Held {
  /** La carte et la cible qui l'ont donné. */
  id: string;
  target: string;
  name: string;
  /** La compétence du test, qui ne peut pas s'en servir. */
  skill: string;
}

export interface GainTest {
  actor: string;
  skill: string;
  /** Les cibles (uuid) contre qui le MJ a accordé l'avantage. */
  granted?: string[];
}

export const testOf = (message: SkillMessage) =>
  message.getFlag(MODULE_ID, TEST_FLAG) as GainTest | undefined;

export function heldBy(actor: { getFlag?: SkillActor['getFlag'] }): Held[] {
  const held = actor.getFlag?.(MODULE_ID, HELD_FLAG);
  return Array.isArray(held) ? (held as Held[]) : [];
}

export const heldId = (message: SkillMessage, target: Target) => `${message.id}:${target.uuid}`;

async function drop(actor: SkillActor, ids: readonly string[]): Promise<void> {
  const held = heldBy(actor);
  const kept = held.filter(({ id }) => !ids.includes(id));
  if (kept.length !== held.length) await actor.setFlag(MODULE_ID, HELD_FLAG, kept);
}

/** Le clic du MJ : accorde l'avantage, ou le retire s'il est encore là. */
export async function toggle(message: SkillMessage, target: Target): Promise<void> {
  const test = testOf(message);
  const actor = test && actorFromUuid<SkillActor>(test.actor);
  if (!actor) return;
  const id = heldId(message, target);
  const others = (test.granted ?? []).filter((uuid) => uuid !== target.uuid);
  if (heldBy(actor).some((held) => held.id === id)) {
    await drop(actor, [id]);
    await message.setFlag(MODULE_ID, TEST_FLAG, { ...test, granted: others });
    return;
  }
  // Une autre session l'a accordé, et il a déjà servi.
  if (test.granted?.includes(target.uuid)) return;
  const held: Held = { id, target: target.uuid, name: target.name, skill: test.skill };
  await actor.setFlag(MODULE_ID, HELD_FLAG, [...heldBy(actor), held]);
  await message.setFlag(MODULE_ID, TEST_FLAG, { ...test, granted: [...others, target.uuid] });
}

/** Les avantages contre une cible désignée, si le test est d'une autre compétence. */
export function advantageSources({ actor, skill }: RollContext): RollSource[] {
  const held = heldBy(actor as unknown as SkillActor);
  if (!held.length) return [];
  const targets = new Set(
    [...game.user!.targets].map(({ actor }) => (actor as { uuid?: string } | null)?.uuid),
  );
  return held
    .filter((one) => one.skill !== skill && targets.has(one.target))
    .map(({ id, name }) => ({
      name: text('source', { name }),
      mode: 'advantage',
      held: { actor: actor.uuid!, id },
    }));
}

/** Chez l'auteur du test publié : l'avantage a servi, même annulé par un désavantage. */
export async function spend(message: { rolls?: { options?: RollOptions }[] }): Promise<void> {
  const used = (message.rolls ?? [])
    .flatMap(({ options }) => sourcesOf(options ?? {}))
    .flatMap(({ held }) => held ?? []);
  for (const uuid of new Set(used.map(({ actor }) => actor))) {
    const actor = actorFromUuid<SkillActor>(uuid);
    const ids = used.filter(({ actor }) => actor === uuid).map(({ id }) => id);
    if (actor?.isOwner) await drop(actor, ids);
  }
}

/** Chez le MJ actif, à la fin de la rencontre : ses combattants n'ont plus d'avantage. */
export async function clear(combat: {
  combatants: Iterable<{ actor: SkillActor | null }>;
}): Promise<void> {
  const actors = new Set([...combat.combatants].map(({ actor }) => actor));
  for (const actor of actors) {
    if (actor && heldBy(actor).length) await actor.setFlag(MODULE_ID, HELD_FLAG, []);
  }
}
