/** Ce que les états de l'acteur apportent à un jet. #67 ajoute les avantages et désavantages. */
import type { RollProvider } from '../../roll-sources';
import { exhaustedLevel } from './state';

export const conditionSources: RollProvider = ({ actor }) => {
  const level = exhaustedLevel(actor);
  if (level <= 0) return [];
  // Le nom de l'état dans les traductions du système.
  return [{ name: game.i18n!.localize('COSMERE.Status.Exhausted'), penalty: level }];
};
