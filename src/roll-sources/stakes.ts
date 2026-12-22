/**
 * « Raise the Stakes » coché d'office à l'ouverture des fenêtres du système ; le joueur peut le décocher. Les fonctions
 * disent quelles actions (`addStakesRule`). Un jet sans fenêtre n'est pas changé.
 */
import { logFeatureError } from '../features/log';
import type { RollItem } from './rolls';

export type StakesRule = (item: RollItem & { type?: string }) => boolean;

const rules = new Map<string, StakesRule>();

export function addStakesRule(name: string, rule: StakesRule): void {
  rules.set(name, rule);
}

/** L'erreur d'une fonction n'écarte pas les autres. */
export function raisesStakes(item: unknown): boolean {
  if (!item) return false;
  for (const [name, rule] of rules) {
    try {
      if (rule(item as Parameters<StakesRule>[0])) return true;
    } catch (error) {
      logFeatureError(name, error);
    }
  }
  return false;
}
