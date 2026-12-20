// Enhanced (#98) : @attr.<x> vaut valeur + bonus dans les données de jet, sous le réglage des états.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addAttributeBonus, wrapRollData } from '../src/features/conditions/enhanced';

const actor = (spdBonus: number) => ({
  system: { attributes: { str: { value: 2, bonus: 0 }, spd: { value: 3, bonus: spdBonus } } },
});
const data = () => ({ name: 'A', attr: { str: 2, spd: 3 } });

afterEach(() => vi.unstubAllGlobals());

describe('addAttributeBonus', () => {
  it('ajoute le bonus à la valeur', () => {
    expect(addAttributeBonus(actor(2), data()).attr).toEqual({ str: 2, spd: 5 });
  });
  it('laisse les données telles quelles sans bonus', () => {
    const d = data();
    expect(addAttributeBonus(actor(0), d)).toBe(d);
  });
  it('accepte un malus et ignore un acteur sans attributs', () => {
    expect(addAttributeBonus(actor(-1), data()).attr?.spd).toBe(2);
    expect(addAttributeBonus({}, data()).attr).toEqual({ str: 2, spd: 3 });
  });
});

describe('wrapRollData', () => {
  function setup(active: boolean) {
    vi.stubGlobal('game', { settings: { get: () => active }, modules: { get: () => undefined } });
    class Actor {
      system = actor(2).system;
      getRollData() {
        return data();
      }
    }
    wrapRollData(Actor);
    return new Actor();
  }
  it('applique le bonus quand le réglage est actif', () => {
    expect(setup(true).getRollData().attr.spd).toBe(5);
  });
  it('rend les données du système quand il est coupé', () => {
    expect(setup(false).getRollData().attr.spd).toBe(3);
  });
});

describe('application des effets', () => {
  it('ne compte pas le bonus pendant qu’un effet s’applique (maximum d’investiture)', () => {
    vi.stubGlobal('game', { settings: { get: () => true }, modules: { get: () => undefined } });
    class Actor {
      system = actor(2).system;
      getRollData() {
        return data();
      }
    }
    class Effect {
      apply(a: Actor) {
        return a.getRollData().attr.spd;
      }
    }
    wrapRollData(Actor, Effect);
    const a = new Actor();
    expect(new Effect().apply(a)).toBe(3);
    expect(a.getRollData().attr.spd).toBe(5);
  });
});
