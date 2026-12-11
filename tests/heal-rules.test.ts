import { describe, expect, it } from 'vitest';
import {
  advantageWithDisadvantage,
  applyTargets,
  healAmount,
  succeeds,
} from '../src/features/heal/rules';

describe('test de soin', () => {
  it('réussit à partir de 15', () => {
    expect(succeeds(14)).toBe(false);
    expect(succeeds(15)).toBe(true);
  });

  it('Soigner : les rangs en Médecine sur une réussite, rien sur un échec', () => {
    expect(healAmount('treat', { success: true, rank: 2 })).toBe(2);
    expect(healAmount('treat', { success: false, rank: 2 })).toBe(0);
  });

  it('Field Medicine : le dé de récupération, plus les rangs sur une réussite', () => {
    expect(healAmount('field', { success: true, rank: 2, recovery: 4 })).toBe(6);
    expect(healAmount('field', { success: false, rank: 2, recovery: 4 })).toBe(4);
  });

  it('Field Medicine : sans dé de récupération (adversaire), les rangs sur une réussite', () => {
    expect(healAmount('field', { success: true, rank: 2 })).toBe(2);
    expect(healAmount('field', { success: false, rank: 2 })).toBe(0);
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
