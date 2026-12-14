import { describe, expect, it } from 'vitest';
import {
  advantageWithDisadvantage,
  applyTargets,
  recoveryFormula,
  succeeds,
} from '../src/features/heal/rules';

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

  it('le désavantage annule un avantage, sinon s’applique', () => {
    expect(advantageWithDisadvantage('advantage')).toBe('none');
    expect(advantageWithDisadvantage('none')).toBe('disadvantage');
    expect(advantageWithDisadvantage(undefined)).toBe('disadvantage');
    expect(advantageWithDisadvantage('disadvantage')).toBe('disadvantage');
  });
});

describe('cibles du bouton, comme les boutons du système (applyButtonsTo)', () => {
  const selected = ['s'];
  const targeted = ['t'];

  it.each([
    [0, ['s']],
    [1, ['t']],
    [2, ['s', 't']],
    [3, ['s']],
    [4, ['t']],
  ])('réglage %i', (mode, expected) => {
    expect(applyTargets(mode, selected, targeted)).toEqual(expected);
  });

  it('retombe sur l’autre liste quand la prioritaire est vide', () => {
    expect(applyTargets(3, [], targeted)).toEqual(['t']);
    expect(applyTargets(4, selected, [])).toEqual(['s']);
  });

  it('ne répète pas un jeton sélectionné et ciblé, et ne modifie pas les listes', () => {
    const both = ['a'];
    expect(applyTargets(2, both, both)).toEqual(['a']);
    expect(both).toEqual(['a']);
  });
});
