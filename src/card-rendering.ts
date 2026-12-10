import { logFeatureError, type FeatureRegistry } from './features';

type RenderHTML = (this: ChatMessage, ...args: unknown[]) => Promise<HTMLElement>;

const wrapped = new WeakSet<object>();

/**
 * Enveloppe `renderHTML` de la classe des messages, une seule fois, pour passer chaque carte rendue aux fonctions
 * actives. Le hook `renderChatMessageHTML` part avant que la classe du système n'ajoute ses sections.
 */
export function wrapCardRendering(
  documentClass: { prototype: object },
  features: FeatureRegistry,
): void {
  const prototype = documentClass.prototype as { renderHTML: RenderHTML };
  if (wrapped.has(prototype)) return;
  wrapped.add(prototype);

  const original = prototype.renderHTML;
  prototype.renderHTML = async function (...args) {
    const html = await original.apply(this, args);
    for (const [name, feature] of Object.entries(features)) {
      try {
        if (feature.isActive()) await feature.onRenderCard(this, html);
      } catch (error) {
        logFeatureError(name, error);
      }
    }
    return html;
  };
}
