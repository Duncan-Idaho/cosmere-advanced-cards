import { describe, expect, it } from 'vitest';
import { instanceName } from './e2e/instance-name';

describe("nom de l'instance du banc e2e", () => {
  it('dérive du dossier de travail, sans égard à la casse', () => {
    const name = instanceName('C:\\Depot\\wt\\t11');
    expect(name).toMatch(/^cac-e2e-[0-9a-f]{8}$/);
    expect(instanceName('c:\\depot\\WT\\t11')).toBe(name);
    expect(instanceName('C:\\Depot\\wt\\t12')).not.toBe(name);
  });
});
