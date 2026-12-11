import { MODULE_ID } from '../constants';

export function logFeatureError(name: string, error: unknown): void {
  console.error(`${MODULE_ID} | ${name}`, error);
}
