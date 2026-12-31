import * as afflicted from './afflicted';
import * as conditions from './conditions';
import * as dialogRollMode from './dialog-roll-mode';
import * as expandTargets from './expand-targets';
import * as externalSources from './external-sources';
import * as focusButtons from './focus-buttons';
import * as heal from './heal';
import * as infusions from './infusions';
import * as injuryOnce from './injury-once';
import { logFeatureError } from './log';
import * as offhandStrike from './offhand-strike';
import * as shardbladeInjury from './shardblade-injury';
import * as plotReroll from './plot-reroll';
import * as raiseStakes from './raise-stakes';
import * as recoverySplit from './recovery-split';
import * as regainConsciousness from './regain-consciousness';
import * as ruleCards from './rule-cards';
import * as skillActions from './skill-actions';
import * as surprisedWeapons from './surprised-weapons';
import * as stanceReactions from './stance-reactions';
import * as stances from './stances';
import * as stateDuration from './state-duration';
import * as zeroHealth from './zero-health';

export { logFeatureError };

/** Une fonction des cartes : un dossier `src/features/<fonction>/` qui exporte ces trois fonctions. */
export interface CardFeature {
  /** Déclare ses réglages, au hook `init`. */
  register(): void;
  /** Dit si la fonction est activée ; relu à chaque carte. */
  isActive(): boolean;
  /** Enrichit une carte rendue, sections du système comprises. */
  onRenderCard(message: ChatMessage, html: HTMLElement): void | Promise<void>;
}

/** Les fonctions par nom, dans l'ordre d'application : `{ <fonction>: import * as … }`. */
export type FeatureRegistry = Readonly<Record<string, CardFeature>>;

// `recoverySplit` passe avant `focusButtons` : il retire les boutons du système de la carte de *Recover*, dont le −1.
export const features: FeatureRegistry = {
  expandTargets,
  recoverySplit,
  plotReroll,
  focusButtons,
  heal,
  injuryOnce,
  shardbladeInjury,
  stances,
  conditions,
  stateDuration,
  offhandStrike,
  dialogRollMode,
  stanceReactions,
  afflicted,
  zeroHealth,
  surprisedWeapons,
  raiseStakes,
  ruleCards,
  infusions,
  regainConsciousness,
  skillActions,
  // Après les fonctions : les sources des autres modules suivent les leurs sur la carte.
  externalSources,
};

/** Enregistre chaque fonction ; l'échec de l'une n'empêche pas les autres. */
export function registerFeatures(registry: FeatureRegistry): void {
  for (const [name, feature] of Object.entries(registry)) {
    try {
      feature.register();
    } catch (error) {
      logFeatureError(name, error);
    }
  }
}
