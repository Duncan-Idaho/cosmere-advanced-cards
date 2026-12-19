/** Ce que les états de l'acteur apportent à un jet. #66 et #67 y ajoutent les leurs. */
import type { RollProvider } from '../../roll-sources';
import { determinedSources } from './determined';

export const conditionSources: RollProvider = (context) => [...determinedSources(context)];
