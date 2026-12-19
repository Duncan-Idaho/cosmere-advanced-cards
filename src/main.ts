import { wrapCardRendering } from './card-rendering';
import { features, registerFeatures } from './features';
import { registerFocusCost } from './focus-cost';

Hooks.once('init', () => {
  registerFeatures(features);
  registerFocusCost();
});

// Au `setup`, la classe des messages du système est en place dans CONFIG.
Hooks.once('setup', () => {
  wrapCardRendering(CONFIG.ChatMessage.documentClass, features);
});
