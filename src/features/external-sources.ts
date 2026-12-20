/** Sur la carte, les sources qu'aucune fonction ne montre : celles des autres modules (API et hook). */
import { showSources, type SourcesMessage } from '../roll-sources';
import { isExternalSource } from '../roll-sources/state';

export function register(): void {}

export function isActive(): boolean {
  return true;
}

export function onRenderCard(message: unknown, html: HTMLElement): void {
  showSources(isExternalSource, message as SourcesMessage, html);
}
