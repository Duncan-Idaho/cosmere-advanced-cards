import { logFeatureError, type FeatureRegistry } from './features';
import { wrap } from './wrap';

const wrapped = new WeakSet<object>();

/**
 * Enveloppe `renderHTML` de la classe des messages, une seule fois, pour passer chaque carte rendue aux fonctions
 * actives. Le hook `renderChatMessageHTML` part avant que la classe du système n'ajoute ses sections.
 */
export function wrapCardRendering(
  documentClass: { prototype: object },
  features: FeatureRegistry,
): void {
  const { prototype } = documentClass;
  if (wrapped.has(prototype)) return;
  wrapped.add(prototype);

  const found = wrap<ChatMessage>(
    prototype,
    'CONFIG.ChatMessage.documentClass.prototype',
    'renderHTML',
    async function (original, ...args) {
      const html = (await original(...args)) as HTMLElement;
      for (const [name, feature] of Object.entries(features)) {
        try {
          if (feature.isActive()) await feature.onRenderCard(this, html);
        } catch (error) {
          logFeatureError(name, error);
        }
      }
      return html;
    },
  );
  if (!found) logFeatureError('cardRendering', new Error('ChatMessage#renderHTML introuvable'));
}
