/** Ce que les états apportent à un jet (#66, #67) : ceux de l'acteur qui le lance et *Prone* sur ses cibles. */
import { MODULE_ID } from '../../constants';
import type { RollContext, RollItem, RollProvider, RollSource } from '../../roll-sources';
import { determinedSources } from './determined';
import { exhaustedLevel, hasCondition } from './state';

type Status = 'exhausted' | 'restrained' | 'empowered' | 'disoriented' | 'prone' | 'focused';

interface TargetToken {
  actor?: { statuses: Set<string> } | null;
  document?: { hidden?: boolean };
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

/** `undefined` : on ne sait pas. La frappe d'une arme est une action contenue dans l'arme, qui porte le type. */
function reach(item: RollItem | null | undefined): string | undefined {
  if (UNARMED.includes(item?.system.id ?? '')) return 'melee';
  return item?.parent?.system?.attack?.type ?? item?.system.attack?.type;
}

/**
 * Les cibles du joueur. Un jeton caché ne compte pas comme à terre : la carte, lue par les joueurs, ne doit rien dire
 * d'un état qu'ils ne voient pas sur le jeton.
 */
function proneSource({ isAttack, item }: RollContext): RollSource | null {
  if (!isAttack || item?.system.damage?.type === 'heal') return null;
  const targets = [...((game.user?.targets ?? []) as unknown as Iterable<TargetToken>)];
  const prone = targets.filter(
    ({ actor, document }) => !document?.hidden && actor?.statuses.has('prone'),
  ).length;
  const type = reach(item);
  if (!prone || (type && type !== 'melee')) return null;

  const name = nameOf('prone');
  if (prone < targets.length) return { name, message: message('proneSome') };
  if (!type) return { name, message: message('proneUnknown') };
  return { name, mode: 'advantage' };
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
  sources.push(...determinedSources(context));
  return sources;
};
