import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('repos.mjs du module du banc est la copie de celui du kit', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  expect(read('./e2e/bench-module/repos.mjs')).toBe(read('./e2e/kit/repos.mjs'));
});
