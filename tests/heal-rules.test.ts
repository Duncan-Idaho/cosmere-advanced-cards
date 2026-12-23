import { describe, expect, it } from 'vitest';
import { recoveryFormula, succeeds } from '../src/features/heal/rules';

describe('test de soin', () => {
  it('réussit à partir de 15', () => {
    expect(succeeds(14)).toBe(false);
    expect(succeeds(15)).toBe(true);
  });

  it('Field Medicine : un seul jet, le dé de récupération plus les rangs sur une réussite', () => {
    expect(recoveryFormula('d6', { success: true, rank: 2 })).toBe('d6 + 2');
    expect(recoveryFormula('d6', { success: false, rank: 2 })).toBe('d6');
    expect(recoveryFormula('d6', { success: true, rank: 0 })).toBe('d6');
  });
});
