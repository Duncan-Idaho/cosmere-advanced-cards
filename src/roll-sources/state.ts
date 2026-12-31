/** Ce que les sources font à un jet : porté par `roll.options.cacSources`, donc gardé avec la carte. */
import { MODULE_ID } from '../constants';
import type { Combination, Effect } from './rules';

export interface SourceState {
  /** La fonction qui apporte la source. */
  from: string;
  /** Le nom montré au joueur. */
  name: string;
  effect?: Effect | undefined;
  /** Seuil d'opportunité sur le d20 ; `off` : décoché par le joueur. */
  opportunity?: { value: number; off?: boolean } | undefined;
  /** Retranché du résultat du test ; `off` : décoché par le joueur. */
  penalty?: { value: number; off?: boolean } | undefined;
  /** Ajouté au résultat du test ; `off` : décoché par le joueur. */
  bonus?: { value: number; off?: boolean } | undefined;
  /** Seuil de complication sur le d20 ; `off` : décoché par le joueur. */
  complication?: { value: number; off?: boolean } | undefined;
  /** Clé de traduction d'un message (ou un texte), qui reçoit `{name}` et `{targets}`. */
  message?: string | undefined;
  /** Les noms des cibles en cause. */
  targets?: string | undefined;
  /** Le désavantage ne vaut que pour ces cibles : la carte dit le premier d20, pour les autres. */
  firstDie?: boolean | undefined;
  /** *Determined* au moment du jet : l'acteur (uuid) à qui la carte offre une opportunité. */
  determined?: string | undefined;
  /** Un avantage gardé par un acteur (uuid), que ce jet dépense. */
  held?: { actor: string; id: string } | undefined;
}

export interface RollState extends Combination {
  /** La fenêtre de jet a été montrée : les modes y sont posés, pas sur le jet. */
  dialog?: boolean;
  sources: SourceState[];
}

/** Ce que portaient les jets quand une posture était la seule source : des cartes publiées l'ont encore. */
export interface StanceRoll {
  name: string;
  advantage?: Omit<Effect, 'mode'>;
  opportunity?: { value: number; off?: boolean };
}

export interface RollOptions {
  cacSources?: RollState | null | undefined;
  cacStance?: StanceRoll;
}

export function sourcesOf({ cacSources, cacStance }: RollOptions): SourceState[] {
  if (cacSources) return cacSources.sources;
  if (!cacStance) return [];
  const { name, advantage, opportunity } = cacStance;
  const effect = advantage && { ...advantage, mode: 'advantage' as const };
  return [{ from: 'stances', name, effect, opportunity }];
}

/** La source d'un jet ajoutée par un écouteur du hook. */
export const HOOK_SOURCE = 'hook';

/** Une source d'un autre module : par l'API (`api:<id>`) ou par le hook. */
export const isExternalSource = (from: string) => from === HOOK_SOURCE || from.startsWith('api:');

export const text = (key: string, data: Record<string, string>) =>
  game.i18n!.format(`${MODULE_ID}.rolls.${key}`, data);

export const messageOf = ({ name, targets = '', message }: SourceState) =>
  message ? game.i18n!.format(message, { name, targets }) : null;
