import { describe, expect, it } from 'vitest';
import { applyTargets } from '../src/apply-targets';

describe('cibles du bouton, comme les boutons du système (applyButtonsTo)', () => {
  const selected = ['s'];
  const targeted = ['t'];

  it.each([
    [0, ['s']],
    [1, ['t']],
    [2, ['s', 't']],
    [3, ['s']],
    [4, ['t']],
  ])('réglage %i, en nombre comme en texte', (mode, expected) => {
    expect(applyTargets(mode, selected, targeted)).toEqual(expected);
    expect(applyTargets(String(mode), selected, targeted)).toEqual(expected);
  });

  it.each([undefined, null, '', 'abc', 7])(
    'valeur illisible (%s) : le défaut du système',
    (mode) => {
      expect(applyTargets(mode, selected, targeted)).toEqual(['s']);
    },
  );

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
