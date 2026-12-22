// États à valeur (#121) : la saisie devient l'effet que lisent le fork d'Advanced Encounters et le système.
import { describe, expect, it } from 'vitest';
import {
  buildEffect,
  isValuedStatus,
  type EffectText,
} from '../src/features/valued-conditions/effect';

const title = (word: string) => word[0]!.toUpperCase() + word.slice(1);
const text: EffectText = {
  status: (status) => (status === 'afflicted' || status === 'enhanced' ? title(status) : status),
  attribute: (id) => ({ spd: 'Speed', str: 'Strength' })[id] ?? id,
  icon: (status) => `icons/${status}.svg`,
};

const flag = (value: object) => ({ 'cosmere-advanced-cards': { value } });

describe('buildEffect', () => {
  it('Afflicted : les dégâts et le type entre crochets, lus par le fork', () => {
    expect(
      buildEffect('afflicted', { formula: ' 2d6 + 1 ', damageType: 'vital' }, text),
    ).toStrictEqual({
      name: 'Afflicted [2d6+1 vital]',
      img: 'icons/afflicted.svg',
      statuses: ['afflicted'],
      changes: [],
      flags: flag({ formula: '2d6+1', damageType: 'vital' }),
    });
  });

  it.each(['1d4', '1D4', '3', '2d8-1'])('Afflicted accepte %s', (formula) => {
    expect(buildEffect('afflicted', { formula, damageType: 'keen' }, text)).not.toBeNull();
  });

  it.each(['', 'beaucoup', '1d', 'd4', '1d4 vital', '1d4+@tier'])(
    'Afflicted refuse « %s »',
    (formula) => {
      expect(buildEffect('afflicted', { formula, damageType: 'keen' }, text)).toBeNull();
    },
  );

  it('Enhanced : +N sur le bonus de l’attribut, comme les effets du Handbook', () => {
    expect(buildEffect('enhanced', { amount: '2', attribute: 'spd' }, text)).toStrictEqual({
      name: 'Enhanced [+2 Speed]',
      img: 'icons/enhanced.svg',
      statuses: ['enhanced'],
      changes: [{ key: 'system.attributes.spd.bonus', mode: 2, value: '2' }],
      flags: flag({ amount: 2, attribute: 'spd' }),
    });
  });

  it('Diminished : le même, en moins', () => {
    const effect = buildEffect('diminished', { amount: '1', attribute: 'str' }, text);
    expect(effect?.name).toBe('diminished [−1 Strength]');
    expect(effect?.changes).toStrictEqual([
      { key: 'system.attributes.str.bonus', mode: 2, value: '-1' },
    ]);
  });

  it.each(['', '0', '-2', '1.5', 'a'])('un montant « %s » est refusé', (amount) => {
    expect(buildEffect('enhanced', { amount, attribute: 'spd' }, text)).toBeNull();
  });

  it('Depleted : le pouvoir dans le nom et le drapeau', () => {
    const effect = buildEffect('depleted', { power: ' [Gold] ' }, text);
    expect(effect?.name).toBe('depleted [Gold]');
    expect(effect?.flags).toStrictEqual(flag({ power: 'Gold' }));
    expect(buildEffect('depleted', { power: ' ' }, text)).toBeNull();
  });

  it('les autres états ne portent pas de valeur, Exhausted compris', () => {
    expect(['afflicted', 'enhanced', 'diminished', 'depleted'].every(isValuedStatus)).toBe(true);
    expect(isValuedStatus('exhausted')).toBe(false);
    expect(isValuedStatus('prone')).toBe(false);
  });
});
