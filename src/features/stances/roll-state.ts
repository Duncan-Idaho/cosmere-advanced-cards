/** Ce qu'une posture fait à un jet : porté par `roll.options.cacStance`, donc gardé avec la carte. */
import { MODULE_ID } from '../../constants';
import type { Advantage } from './roll-rules';
import type { Stance } from './stance';

export interface StanceRoll {
  stance: Stance;
  /** Le nom du talent de l'acteur. */
  name: string;
  /** La fenêtre de jet a été montrée : l'avantage y est posé, pas sur le jet. */
  dialog?: boolean;
  advantage?: Advantage | undefined;
  /** Seuil d'opportunité abaissé ; `off` : décoché par le joueur. */
  opportunity?: { value: number; off?: boolean } | undefined;
}

export const text = (key: string, data?: Record<string, string>) => {
  const id = `${MODULE_ID}.stances.${key}`;
  return data ? game.i18n!.format(id, data) : game.i18n!.localize(id);
};
