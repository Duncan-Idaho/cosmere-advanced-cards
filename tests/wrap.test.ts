// L'enrobage des méthodes et accesseurs (#89), sans libWrapper et avec une doublure de libWrapper.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wrap } from '../src/wrap';

function sample() {
  class Base {
    value = 2;
    get total() {
      return this.value;
    }
    double(n: number) {
      return this.value * n;
    }
  }
  return class extends Base {};
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('sans libWrapper', () => {
  it('enrobe une méthode et un accesseur hérités, sans toucher la classe parente', () => {
    const Sample = sample();
    const Parent = Object.getPrototypeOf(Sample) as typeof Sample;
    expect(
      wrap<{ value: number }>(Sample.prototype, 'x', 'double', function (original, n) {
        return (original(n) as number) + this.value;
      }),
    ).toBe(true);
    expect(wrap(Sample.prototype, 'x', 'total', (original) => (original() as number) + 1)).toBe(
      true,
    );

    expect(new Sample().double(5)).toBe(12);
    expect(new Sample().total).toBe(3);
    expect(new Parent().double(5)).toBe(10);
    expect(new Parent().total).toBe(2);
  });

  it('refuse une propriété absente ou qui n’est pas une méthode', () => {
    expect(wrap({ a: 1 }, 'x', 'a', () => 0)).toBe(false);
    expect(wrap({}, 'x', 'b', () => 0)).toBe(false);
  });
});

describe('avec libWrapper', () => {
  function stub(active: boolean, register = vi.fn()) {
    vi.stubGlobal('libWrapper', { register });
    vi.stubGlobal('game', { modules: { get: () => ({ active }) } });
    return register;
  }

  it('lui confie l’enrobage, sans redéfinir la propriété', () => {
    const register = stub(true);
    const Sample = sample();
    const wrapper = (original: () => unknown) => original();
    wrap(Sample.prototype, 'CONFIG.a.prototype', 'total', wrapper);
    wrap(Sample.prototype, 'CONFIG.a.prototype', 'double', wrapper, { mixed: true });

    expect(register.mock.calls).toEqual([
      ['cosmere-advanced-cards', 'CONFIG.a.prototype.total', wrapper, 'WRAPPER'],
      ['cosmere-advanced-cards', 'CONFIG.a.prototype.double', wrapper, 'MIXED'],
    ]);
    expect(Object.getOwnPropertyNames(Sample.prototype)).toEqual(['constructor']);
  });

  it('désactivé, ou refusant : l’enrobage est fait quand même', () => {
    const register = stub(false);
    const Sample = sample();
    wrap(Sample.prototype, 'x', 'total', () => 7);
    expect(register).not.toHaveBeenCalled();
    expect(new Sample().total).toBe(7);

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stub(
      true,
      vi.fn(() => {
        throw new Error('refus');
      }),
    );
    wrap(Sample.prototype, 'x', 'double', () => 9);
    expect(new Sample().double(1)).toBe(9);
    expect(error).toHaveBeenCalledOnce();
  });
});
