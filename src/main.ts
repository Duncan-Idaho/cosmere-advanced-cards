import { registerApi } from './api';
import { wrapCardRendering } from './card-rendering';
import { wrapConfigureDialog } from './features/dialog-roll-mode';
import { wrapRollData } from './features/conditions/enhanced';
import { features, logFeatureError, registerFeatures } from './features';
import { registerFocusCost } from './focus-cost';
import { installPenaltyFloor, registerRollSources } from './roll-sources';

Hooks.once('init', () => {
  registerFeatures(features);
  registerFocusCost();
  registerRollSources();
  registerApi();
});

// Au `setup`, la classe des messages du système est en place dans CONFIG.
Hooks.once('setup', () => {
  wrapCardRendering(CONFIG.ChatMessage.documentClass, features);
  wrapRollData(CONFIG.Actor.documentClass, CONFIG.ActiveEffect.documentClass);
  try {
    installPenaltyFloor(CONFIG.Dice.rolls);
  } catch (error) {
    logFeatureError('rollSources', error);
  }
  try {
    wrapConfigureDialog(CONFIG.Dice.rolls);
  } catch (error) {
    logFeatureError('dialogRollMode', error);
  }
});
