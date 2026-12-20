/**
 * *Brace* (#99) : l'action de base n'a aucun effet dans ses données (système 3.1.2, `packs/actions/basic/brace.json`).
 * L'utiliser pose l'état « Braced » (un effet du module) ; les attaques contre le personnage gagnent un désavantage tant
 * qu'il dure ; attaquer, se déplacer ou la fin du combat y met fin. Le couvert n'est pas connu du module : rien n'est
 * bloqué, des messages rappellent la règle.
 */
import { MODULE_ID } from '../../constants';
import type { RollContext, RollSource } from '../../roll-sources';
import { logFeatureError } from '../log';

export const BRACED = 'braced';
const BRACE_ID = 'brace';
const ICON = `modules/${MODULE_ID}/assets/braced.svg`;

interface BraceEffect {
  id: string;
  statuses: Set<string>;
  flags?: Record<string, { braced?: boolean } | undefined>;
}

export interface BraceActor {
  uuid: string;
  name: string;
  statuses: Set<string>;
  effects: Iterable<BraceEffect>;
  createEmbeddedDocuments(type: 'ActiveEffect', data: object[]): Promise<unknown>;
  deleteEmbeddedDocuments(type: 'ActiveEffect', ids: string[]): Promise<unknown>;
}

export interface BraceItem {
  type: string;
  uuid?: string;
  actor?: BraceActor | null;
  system: { id?: string; damage?: { formula?: string | null; type?: string | null } };
}

interface TargetToken {
  actor?: { statuses: Set<string> } | null;
  document?: { hidden?: boolean };
}

const text = (key: string, data?: Record<string, string>) =>
  data
    ? game.i18n!.format(`${MODULE_ID}.brace.${key}`, data)
    : game.i18n!.localize(`${MODULE_ID}.brace.${key}`);

export const bracedName = () => text('name');

const braceEffects = (actor: BraceActor) =>
  [...actor.effects].filter((effect) => effect.flags?.[MODULE_ID]?.braced);

/** Désavantage contre une cible Braced ; un jeton caché ne compte pas (la carte est lue par les joueurs). */
export function braceSources({ isAttack, item }: RollContext): RollSource[] {
  if (!isAttack || item?.system.damage?.type === 'heal') return [];
  const targets = [...((game.user?.targets ?? []) as unknown as Iterable<TargetToken>)];
  const braced = targets.filter(
    (target) => !target.document?.hidden && target.actor?.statuses.has(BRACED),
  ).length;
  if (!braced) return [];
  const name = bracedName();
  const key = braced < targets.length ? 'some' : 'side';
  return [{ name, mode: 'disadvantage', message: `${MODULE_ID}.brace.${key}` }];
}

/** Une attaque : une arme, ou une action qui inflige des dégâts. */
function isAttackItem({ type, system }: BraceItem): boolean {
  if (type === 'weapon') return true;
  return type === 'action' && Boolean(system.damage?.formula) && system.damage?.type !== 'heal';
}

export async function endBrace(actor: BraceActor | null | undefined): Promise<void> {
  if (!actor) return;
  const ids = braceEffects(actor).map((effect) => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
}

async function remind(actor: BraceActor, key: string): Promise<void> {
  await (
    globalThis as unknown as { ChatMessage: { create(data: object): Promise<unknown> } }
  ).ChatMessage.create({
    content: `<p class="cac-brace">${text(key, { name: actor.name })}</p>`,
    speaker: { alias: actor.name },
    flags: { [MODULE_ID]: { brace: true } },
  });
}

/** `cosmere-rpg.useItem`, chez qui utilise l'action : *Brace* pose l'état ; une attaque y met fin. */
export async function onUseItem(item: BraceItem): Promise<void> {
  const actor = item.actor;
  if (!actor) return;
  if (item.type === 'action' && item.system.id === BRACE_ID) {
    if (!actor.statuses.has(BRACED)) {
      await actor.createEmbeddedDocuments('ActiveEffect', [
        {
          // Le système lit l'identifiant d'un effet à statut dès `_preCreate` (`active-effect.ts:24`) : il le faut.
          _id: foundry.utils.randomID(),
          name: bracedName(),
          img: ICON,
          statuses: [BRACED],
          origin: item.uuid,
          flags: { [MODULE_ID]: { braced: true } },
        },
      ]);
    }
    await remind(actor, actor.statuses.has('prone') ? 'pronePermitted' : 'coverRequired');
    return;
  }
  if (isAttackItem(item)) await endBrace(actor);
}

export interface MovedToken {
  actor?: BraceActor | null;
}

/** Le jeton a changé de place : fin pour le client de celui qui l'a déplacé. */
export function onUpdateToken(token: MovedToken, changes: Record<string, unknown>, userId: string) {
  if (userId !== game.user?.id) return;
  if (!('x' in changes || 'y' in changes || 'elevation' in changes)) return;
  endBrace(token.actor).catch((error: unknown) => logFeatureError('conditions', error));
}

export interface EndedCombat {
  combatants: Iterable<{ actor: BraceActor | null }>;
}

/** Fin de rencontre : un seul client, le MJ actif. */
export function onDeleteCombat(combat: EndedCombat) {
  if (!game.users!.activeGM?.isSelf) return;
  const actors = new Map<string, BraceActor>();
  for (const { actor } of combat.combatants) if (actor) actors.set(actor.uuid, actor);
  for (const actor of actors.values()) {
    endBrace(actor).catch((error: unknown) => logFeatureError('conditions', error));
  }
}
