/** Ce que les états apportent à un jet (#66, #67) : ceux de l'acteur qui le lance et *Prone* sur ses cibles. */
import { MODULE_ID } from '../../constants';
import type { RollContext, RollItem, RollProvider, RollSource } from '../../roll-sources';
import { inReach, type Placed } from '../stances/position-rules';
import { braceSources } from './brace';
import { determinedSources } from './determined';
import { exhaustedLevel, hasCondition } from './state';

type Status = 'exhausted' | 'restrained' | 'empowered' | 'disoriented' | 'prone' | 'focused';

interface TokenPlace {
  x: number;
  y: number;
  elevation: number;
  width: number;
  height: number;
  hidden?: boolean;
  parent?: { grid: { size: number; distance: number } } | null;
  object?: { controlled?: boolean } | null;
}

interface TargetToken {
  actor?: { statuses: Set<string> } | null;
  document?: TokenPlace;
}

/** L'attaque à mains nues est une action sans arme : la basique, et celle de certains adversaires. */
const UNARMED = ['unarmed-attack', 'strike-unarmed'];

/** Le nom que le système donne à l'état. */
export function nameOf(status: Status): string {
  const { COSMERE } = CONFIG as unknown as {
    COSMERE?: { statuses?: Record<string, { label?: string }> };
  };
  const label = COSMERE?.statuses?.[status]?.label;
  return label ? game.i18n!.localize(label) : status;
}

const message = (key: string) => `${MODULE_ID}.rolls.conditions.${key}`;

/** Une description qui parle de portée : l'attaque peut se faire à distance. */
const RANGED_TEXT = /\brang(e|ed)\b|portée|à distance/i;
/** L'allonge écrite dans une description, en pieds ou en mètres. */
const REACH_TEXT = /(?:\breach|\ballonge)\D{0,3}(\d+(?:[.,]\d+)?)\s*(m\b)?/i;

/** Une case, en pieds et en mètres. */
const SQUARE_FEET = 5;
const SQUARE_METERS = 1.5;

/** Le type de l'arme qui porte la frappe, ou de l'action ; les attaques des adversaires n'en ont pas. */
function attackType(item: RollItem | null | undefined): string | undefined {
  if (UNARMED.includes(item?.system.id ?? '')) return 'melee';
  return item?.parent?.system?.attack?.type ?? item?.system.attack?.type;
}

/** L'allonge en cases : celle du trait *reach* de l'arme, sinon celle que dit la description, sinon 1. */
function reachOf(item: RollItem | null | undefined): number {
  const weapon = item?.parent;
  if (weapon?.isTraitActive?.('reach')) {
    return 1 + (weapon.system?.attack?.range?.value ?? SQUARE_FEET) / SQUARE_FEET;
  }
  const [, value, meters] = REACH_TEXT.exec(item?.system.description?.value ?? '') ?? [];
  if (!value) return 1;
  return Number(value.replace(',', '.')) / (meters ? SQUARE_METERS : SQUARE_FEET);
}

function place(token: TokenPlace): Placed | null {
  const grid = token.parent?.grid;
  if (!grid) return null;
  return {
    x: token.x / grid.size,
    y: token.y / grid.size,
    z: token.elevation / grid.distance,
    width: token.width,
    height: token.height,
  };
}

/** Le jeton de l'attaquant sur la scène affichée : celui qui est contrôlé, sinon le premier. */
function attackerPlace(actor: RollContext['actor']): Placed | null {
  const tokens = (actor.getActiveTokens?.(false, true) ?? []) as TokenPlace[];
  const token = tokens.find(({ object }) => object?.controlled) ?? tokens[0];
  return token ? place(token) : null;
}

/**
 * Les cibles du joueur. Un jeton caché ne compte pas comme à terre : la carte, lue par les joueurs, ne doit rien dire
 * d'un état qu'ils ne voient pas sur le jeton. Une cible hors d'allonge est attaquée à distance ou au lancer.
 */
function proneSource({ actor, isAttack, item }: RollContext): RollSource | null {
  if (!isAttack || item?.system.damage?.type === 'heal') return null;
  const targets = [...((game.user?.targets ?? []) as unknown as Iterable<TargetToken>)];
  const prone = targets.filter(
    (target) => !target.document?.hidden && target.actor?.statuses.has('prone'),
  ).length;
  if (!prone) return null;

  const name = nameOf('prone');
  const type = attackType(item);
  if (type && type !== 'melee') return { name, message: message('proneRanged') };
  const text = item?.system.description?.value ?? '';
  const mayShoot = !type && RANGED_TEXT.test(text);
  if (mayShoot && !REACH_TEXT.test(text)) return { name, message: message('proneUnknown') };
  if (prone < targets.length) return { name, message: message('proneSome') };

  const attacker = attackerPlace(actor);
  if (!attacker) {
    return mayShoot ? { name, message: message('proneUnknown') } : { name, mode: 'advantage' };
  }
  const reach = reachOf(item);
  const far = targets.some(({ document }) => {
    const target = document && place(document);
    return target ? !inReach({ ...attacker, reach }, target) : false;
  });
  return far ? { name, message: message('proneFar') } : { name, mode: 'advantage' };
}

export const conditionSources: RollProvider = (context) => {
  const { actor, skill } = context;
  const sources: RollSource[] = [];
  if (hasCondition(actor, 'restrained')) {
    sources.push({
      name: nameOf('restrained'),
      mode: 'disadvantage',
      message: message('restrained'),
    });
  }
  if (hasCondition(actor, 'empowered')) {
    sources.push({ name: nameOf('empowered'), mode: 'advantage' });
  }
  if (hasCondition(actor, 'disoriented')) {
    const name = nameOf('disoriented');
    sources.push(
      skill === 'prc' ? { name, mode: 'disadvantage' } : { name, message: message('disoriented') },
    );
  }
  const prone = proneSource(context);
  if (prone) sources.push(prone);
  const level = exhaustedLevel(actor);
  if (level > 0) sources.push({ name: nameOf('exhausted'), penalty: level });
  sources.push(...braceSources(context));
  sources.push(...determinedSources(context));
  return sources;
};
