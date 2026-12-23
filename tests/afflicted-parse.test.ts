import { describe, expect, it } from 'vitest';
import { amountFormula, readAfflictions, targetedDefense } from '../src/features/afflicted/parse';

// Textes écrits pour les essais, aux formes rencontrées.
const skills: Record<string, { rank: number; mod: number }> = {
  survival: { rank: 2, mod: 4 },
  division: { rank: 3, mod: 6 },
};
const resolve = {
  skill: (name: string) => skills[name.toLowerCase()],
  data: (path: string) => (path === 'skills.lwp.mod' ? 3 : undefined),
};

const read = (text: string) =>
  readAfflictions(text).map((found) => ({
    formula: amountFormula(found, resolve),
    type: found.type,
    ...(found.focus && { focus: found.focus }),
  }));

describe('lecture de *Afflicted*', () => {
  it.each([
    ['<p>The target is <strong>Afflicted</strong> [1d4 vital].</p>', '1d4', 'vital'],
    ['<p>The target becomes Afflicted [[/r 1d4]] vital.</p>', '1d4', 'vital'],
    ['<p>The target becomes Afflicted [ [[/r 1d8]] ] until healed.</p>', '1d8', null],
    ['<p>The target becomes Afflicted [[damage 1d4 Vital]].</p>', '1d4', 'vital'],
    ['<p>The target becomes Afflicted [[damage 1d6 Keen average]] for now.</p>', '1d6', 'keen'],
    ['<p>The target becomes Afflicted [[[/r 2d4]] energy].</p>', '2d4', 'energy'],
    ['<p>The target becomes Afflicted [[damage 1d4 + @skills.lwp.mod Keen]].</p>', '1d4+3', 'keen'],
    [
      '<p>It becomes Afflicted [vital damage equal to 3 + your ranks in Survival] for 1 round.</p>',
      '5',
      'vital',
    ],
    [
      '<p>It becomes Afflicted [impact damage equal to 1d4 + your Division modifier].</p>',
      '1d4+6',
      'impact',
    ],
  ])('%s', (text, formula, type) => {
    expect(read(text)).toEqual([{ formula, type }]);
  });

  it('prend le montant de l’état, pas celui de la touche', () => {
    const text =
      '<p><strong>Hit</strong> [[damage 1d10 Keen average]], and the target becomes Afflicted [[damage 1d4 Vital]].</p>';
    expect(read(text)).toEqual([{ formula: '1d4', type: 'vital' }]);
  });

  it('montant annoncé après la phrase : modificateur d’un surge', () => {
    const text =
      '<p>For the duration, the target becomes <strong>Afflicted</strong>, and the ground burns. Both effects deal energy damage equal to your <strong>Division</strong> modifier.</p>' +
      '<p>If they succeed, the target’s <strong>Afflicted</strong> condition ends early.</p>';
    expect(read(text)).toEqual([{ formula: '6', type: 'energy' }]);
  });

  it('montant illisible : le bouton reste, le montant sera demandé', () => {
    expect(read('<p>It becomes Afflicted [vital damage equal to half its speed].</p>')).toEqual([
      { formula: null, type: 'vital' },
    ]);
  });

  it('plusieurs *Afflicted* : chacun le sien, sans doublon', () => {
    const text =
      '<p>It becomes Afflicted [1d4 vital] and Afflicted [1d6 energy].</p><p>Reminder: Afflicted [1d4 vital].</p>';
    expect(read(text)).toEqual([
      { formula: '1d4', type: 'vital' },
      { formula: '1d6', type: 'energy' },
    ]);
  });

  it.each([
    '<p>You remove the Afflicted [1d4 vital] condition.</p>',
    '<p>You ignore Afflicted [1d4 vital].</p>',
    '<p>This ends one Afflicted [1d4 vital] effect on an ally.</p>',
    '<p>While Afflicted [1d4 vital], you glow.</p>',
    '<p>You are immune to Afflicted [1d4 vital].</p>',
    '<p>An Afflicted target takes a penalty.</p>',
    '<p>The target becomes Afflicted.</p>',
    '<p>It deals [1d8 keen] damage.</p>',
    '',
  ])('rien : %s', (text) => {
    expect(read(text)).toEqual([]);
  });

  it.each([
    'On a hit, you can also spend 1 focus to make the target Afflicted [1d4 vital].',
    'On a hit, the beast can spend 1 focus to cause the target to become Afflicted [1d4 vital].',
    'You may spend one focus. If you do, the target becomes Afflicted [1d4 vital].',
  ])('option à 1 focus : %s', (text) => {
    expect(read(text)).toEqual([
      { formula: '1d4', type: 'vital', focus: { cost: 1, perTarget: false } },
    ]);
  });

  it('1 focus par cible', () => {
    const text = 'You can spend 1 focus per target to make each enemy Afflicted [1d4 vital].';
    expect(read(text)[0]!.focus).toEqual({ cost: 1, perTarget: true });
  });

  it('un coût d’activation n’est pas une option', () => {
    const text = 'Spend 1 focus. The target becomes Afflicted [1d4 vital].';
    expect(read(text)[0]!.focus).toBeUndefined();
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
