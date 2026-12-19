import { wrapCardRendering } from './card-rendering';
import { features, registerFeatures } from './features';
import { registerFocusCost } from './focus-cost';
import { registerRollSources } from './roll-sources';

Hooks.once('init', () => {
  registerFeatures(features);
  registerFocusCost();
  registerRollSources();
});

// Au `setup`, la classe des messages du système est en place dans CONFIG.
Hooks.once('setup', () => {
  wrapCardRendering(CONFIG.ChatMessage.documentClass, features);
});
