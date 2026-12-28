import { registerApi } from './api';
import { watchStrikes } from './features/rule-cards';
import { wrapCardRendering } from './card-rendering';
import { wrapConfigureDialog } from './features/dialog-roll-mode';
import { wrapRollData } from './features/conditions/enhanced';
import { onCombatStart } from './features/surprised-weapons';
import { features, logFeatureError, registerFeatures } from './features';
import { registerFocusCost } from './focus-cost';
import { installPenaltyFloor, registerRollSources } from './roll-sources';

// Avant tout `init` : celui du socle, qui rend son API, peut passer avant le nôtre.
onCombatStart();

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
    watchStrikes(CONFIG.Actor.documentClass);
  } catch (error) {
    logFeatureError('ruleCards', error);
  }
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
