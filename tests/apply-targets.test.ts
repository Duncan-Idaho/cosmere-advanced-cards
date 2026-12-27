import { describe, expect, it } from 'vitest';
import { applyTargets } from '../src/apply-targets';

describe('cibles du bouton, comme les boutons du système (applyButtonsTo)', () => {
  const selected = ['s'];
  const targeted = ['t'];

  it.each([
    [0, 'SelectedOnly', ['s']],
    [1, 'TargetedOnly', ['t']],
    [2, 'SelectedAndTargeted', ['s', 't']],
    [3, 'PrioritizeSelected', ['s']],
    [4, 'PrioritizeTargeted', ['t']],
  ])('réglage %i / %s : mêmes cibles dans les trois formats', (mode, word, expected) => {
    for (const value of [mode, String(mode), word]) {
      expect(applyTargets(value, selected, targeted)).toEqual(expected);
    }
  });

  it.each([undefined, null, '', 'abc', 'PrioritiseTargeted', 'toString', 7])(
    'valeur illisible (%s) : le défaut du système',
    (mode) => {
      expect(applyTargets(mode, selected, targeted)).toEqual(['s']);
    },
  );

  it('retombe sur l’autre liste quand la prioritaire est vide', () => {
    for (const value of [3, 'PrioritizeSelected']) {
      expect(applyTargets(value, [], targeted)).toEqual(['t']);
    }
    for (const value of [4, 'PrioritizeTargeted']) {
      expect(applyTargets(value, selected, [])).toEqual(['s']);
    }
  });

  it('ne répète pas un jeton sélectionné et ciblé, et ne modifie pas les listes', () => {
    const both = ['a'];
    expect(applyTargets(2, both, both)).toEqual(['a']);
    expect(both).toEqual(['a']);
  });
});
