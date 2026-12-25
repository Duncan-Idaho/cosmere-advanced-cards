// L'option payée en focus d'un texte qui pose *Afflicted*, et la défense visée. Textes écrits pour les essais.
import {
  readEffects,
  type PowerText,
  type Resolver,
} from 'cosmere-enhanced-system/src/catalog/read-text';
import { describe, expect, it } from 'vitest';
import { targetedDefense } from '../src/attack-cards';
import { announced } from '../src/features/afflicted/focus-option';

const focusOptions = (text: string) => announced(text).map(({ focus }) => focus);

const ONE = { cost: 1, perTarget: false };

describe('option en focus', () => {
  it.each([
    'On a hit, you can also spend 1 focus to make the target Afflicted [1d4 vital].',
    'On a hit, the beast can spend 1 focus to cause the target to become Afflicted [1d4 vital].',
    'You may spend one focus. If you do, the target becomes Afflicted [1d4 vital].',
  ])('à 1 focus : %s', (text) => {
    expect(focusOptions(text)).toEqual([ONE]);
  });

  it('1 focus par cible', () => {
    const text = 'You can spend 1 focus per target to make each enemy Afflicted [1d4 vital].';
    expect(focusOptions(text)).toEqual([{ cost: 1, perTarget: true }]);
  });

  it.each([
    ['[ [[/r 1d8]] ]', { formula: '1d8', damageType: 'vital' }],
    ['[energy damage equal to half its speed]', { formula: '', damageType: 'energy' }],
    ['[2d4 + 3 keen]', { formula: '2d4+3', damageType: 'keen' }],
  ])('montant deviné pour la fenêtre : %s', (amount, hint) => {
    expect(announced(`The target becomes Afflicted ${amount}.`)[0]!.hint).toEqual(hint);
  });

  it('un coût d’activation n’est pas une option', () => {
    expect(focusOptions('Spend 1 focus. The target becomes Afflicted [1d4 vital].')).toEqual([
      null,
    ]);
  });

  it.each([
    '<p>You remove the Afflicted [1d4 vital] condition.</p>',
    '<p>While Afflicted [1d4 vital], you glow.</p>',
    '<p>An Afflicted target takes a penalty.</p>',
    '',
  ])('rien : %s', (text) => {
    expect(focusOptions(text)).toEqual([]);
  });

  /** L'option se rattache à l'état par son rang : les deux lectures doivent en compter autant. */
  it.each([
    [
      '<p>It becomes Afflicted [1d4 vital]. You can spend 1 focus to make it Afflicted [1d6 energy].</p><p>Reminder: Afflicted [1d4 vital].</p>',
      [null, ONE],
    ],
    ['<p>The target becomes Afflicted [[damage 1d4 + @skills.lwp.mod Keen]].</p>', [null]],
    ['<p>It becomes Afflicted [vital damage equal to 3 + your ranks in Survival].</p>', [null]],
    ['<p>You ignore Afflicted [1d4 vital]. The target becomes Afflicted [1d8 vital].</p>', [null]],
  ])('même compte et même ordre que le socle : %s', (value, expected) => {
    const read = readEffects(
      { html: value } as PowerText,
      {
        skill: () => ({ rank: 2, mod: 4 }),
        data: () => 3,
      } as unknown as Resolver,
    );
    const states = read.filter(({ status }) => status === 'afflicted');
    expect(focusOptions(value)).toEqual(expected);
    expect(states).toHaveLength(expected.length);
  });
});

describe('défense visée par le pouvoir', () => {
  it.each([
    ['un paragraphe', '<p>Attack the target’s physical defense</p><p>The snare holds.</p>'],
    ['une ligne', '<p>Attack the target’s physical defense<br>The snare holds.</p>'],
    ['un élément de liste', '<ul><li>Attack their physical defense</li><li>Hold</li></ul>'],
  ])('lue en fin d’%s, avant une autre défense', (_, start) => {
    const text = `${start}<p>Escaping is a test against your spiritual defense.</p>`;
    expect(targetedDefense(text)).toBe('phy');
  });

  it('lue à travers les balises et les espaces insécables', () => {
    const text = '<p>Test against their <strong>cognitive</strong>&nbsp;<em>defense</em>.</p>';
    expect(targetedDefense(text)).toBe('cog');
  });

  it('physique par défaut', () => {
    expect(targetedDefense('<p>The target becomes Afflicted [1d4 vital].</p>')).toBe('phy');
  });
});
