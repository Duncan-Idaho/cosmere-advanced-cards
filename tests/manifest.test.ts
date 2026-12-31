import { describe, expect, it } from 'vitest';
import manifest from '../module.json';
import en from '../lang/en.json';
import fr from '../lang/fr.json';
import { MODULE_ID } from '../src/constants';

describe('module.json', () => {
  it('porte l’identifiant du module', () => {
    expect(manifest.id).toBe('cosmere-advanced-cards');
    expect(MODULE_ID).toBe(manifest.id);
  });

  it('déclare le système (3.0.0 minimum) et Foundry 13 ou plus, vérifié jusqu’en 14', () => {
    // Pas de `maximum` ; `verified` suit la dernière version de Foundry où le banc complet a joué avec le système.
    expect(manifest.compatibility).toEqual({ minimum: '13', verified: '14.371' });
    expect(manifest.relationships.systems).toEqual([
      { id: 'cosmere-rpg', type: 'system', compatibility: { minimum: '3.0.0' } },
    ]);
  });

  it('exige Cosmere Enhanced System, avec l’adresse de son manifeste', () => {
    expect(manifest.relationships.requires).toEqual([
      {
        id: 'cosmere-enhanced-system',
        type: 'module',
        manifest:
          'https://github.com/Duncan-Idaho/cosmere-enhanced-system/releases/latest/download/module.json',
        compatibility: { minimum: '1.21.0' },
      },
    ]);
  });

  it('avertit que le module est écrit par une IA', () => {
    expect(manifest.description).toMatch(/\bAI\b/);
  });

  it('déclare le code construit', () => {
    expect(manifest.esmodules).toEqual(['cosmere-advanced-cards.js']);
  });

  it('n’a ni compendium ni canal : les actions et les écritures sont au socle', () => {
    expect(manifest).not.toHaveProperty('packs');
    expect(manifest).not.toHaveProperty('socket');
  });

  it('a les mêmes clés de traduction en anglais et en français', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });
});
