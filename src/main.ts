import { wrapCardRendering } from './card-rendering';
import { features, registerFeatures } from './features';

Hooks.once('init', () => {
  registerFeatures(features);
});

// Au `setup`, la classe des messages du système est en place dans CONFIG.
Hooks.once('setup', () => {
  wrapCardRendering(CONFIG.ChatMessage.documentClass, features);
});
