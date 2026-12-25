---
contract: 1
delivery: production
merge: auto
close:
  default: agent
central: false
---

# Contrat du projet

Ce fichier est importé par le `CLAUDE.md` du dépôt (ligne `@.claude/contract.md`) : toute session ouverte ici le lit.

## Livraison

Une session livre jusqu'à la production : PR vers `main`, fusion, et au besoin une **release** GitHub stable (publiée,
l'Action `release.yml` y attache `module.json` et `module.zip`). Plus de pré-release (décision de l'humain) : le numéro
suit SemVer, sans suffixe `-pre`, et la section « À venir » du `CHANGELOG.md` devient celle de la version.

Exception pour la 1.0 (décision de l'humain, #137) : elle sort d'abord en **pré-versions** (`0.9.0`, `0.9.1`…, sans suffixe),
releases GitHub cochées « pre-release », jamais `latest` ; leur manifeste pointe vers lui-même (`release-manifest.ts`). La
session ne publie pas la `1.0.0` stable sans l'accord de l'humain, donné après sa recette.

## Validation

`npm run build`, `npm run typecheck`, `npm run lint` et `npm test` verts en local, puis la CI verte. Un changement
visible en jeu est essayé par le banc (`npm run test:e2e`) ; ce qui n'a pas pu l'être est dit dans l'issue.

## Fusion

La session fusionne elle-même sa PR, sans `--admin`, **après** la CI verte : `gh pr checks <n> --watch`, puis
`gh pr merge <n> --merge`. Pas de `--auto` : `main` n'exige aucune vérification (décision de l'humain : pas de
protection de branche, #9), donc `--auto` fusionnerait sans attendre la CI. Si la CI échoue, corriger et pousser.

## Fermeture

La session ferme l'issue quand sa PR est fusionnée et la CI verte. Les issues `close:human` restent ouvertes.

## Quand solliciter l'humain

- Décision irréversible ou structurante (format des données, identifiants publics), version majeure, exigence ambiguë.
- Recette en jeu (fin de jalon).
- Tout ce qui toucherait au contenu sous licence (textes, images ou compendiums des livres).
- Sinon, décider seul et écrire la décision dans l'issue.

## Modèles

Opus pour une conception ou un arbitrage délicat ; Sonnet pour le travail courant.
