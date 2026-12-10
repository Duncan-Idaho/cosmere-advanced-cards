---
contract: 1
delivery: preproduction
merge: auto
close:
  default: agent
central: false
---

# Contrat du projet

Ce fichier est importé par le `CLAUDE.md` du dépôt (ligne `@.claude/contract.md`) : toute session ouverte ici le lit.

## Livraison

Une session livre jusqu'à la préproduction : PR vers `main`, fusion, et au besoin une **pré-release** GitHub (publiée, l'Action
`release.yml` y attache `module.json` et `module.zip`). Une release stable n'est publiée que sur demande de l'humain.

## Validation

`npm run build`, `npm run typecheck`, `npm run lint` et `npm test` verts en local, puis la CI verte. Un changement
visible en jeu est essayé dans une instance de l'atelier ; ce qui n'a pas pu l'être est dit dans l'issue.

## Fusion

La session fusionne elle-même sa PR, sans `--admin`, **après** la CI verte : `gh pr checks <n> --watch`, puis
`gh pr merge <n> --merge`. Pas de `--auto` : `main` n'exige aucune vérification (décision de l'humain : pas de
protection de branche, #9), donc `--auto` fusionnerait sans attendre la CI. Si la CI échoue, corriger et pousser.

## Fermeture

La session ferme l'issue quand sa PR est fusionnée et la CI verte. Les issues `close:human` restent ouvertes.

## Quand solliciter l'humain

- Décision irréversible ou structurante (format des données, identifiants publics), release stable, exigence ambiguë.
- Recette en jeu (fin de jalon).
- Tout ce qui toucherait au contenu sous licence (textes, images ou compendiums des livres).
- Sinon, décider seul et écrire la décision dans l'issue.

## Modèles

Opus pour une conception ou un arbitrage délicat ; Sonnet pour le travail courant.
