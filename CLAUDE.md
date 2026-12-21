# Cosmere Advanced Cards

Module Foundry VTT `cosmere-advanced-cards` : base des enrichissements des cartes de jet et des actions du système
Cosmere RPG, chaque fonction activable dans les réglages. Première fonction : ouvrir automatiquement la section des
cibles des cartes de jet. Cadrage et décisions : Duncan-Idaho/foundry-atelier#51 ; les enrichissements à venir
(boutons de focus, suites d'un test…) sortent de l'analyse Duncan-Idaho/foundry-atelier#50. Le suivi du travail est
dans les issues GitHub.

@.claude/contract.md

## Atelier Foundry

Avant de travailler, lire le `CLAUDE.md` de l'atelier commun, puis ce qu'il indique (manifeste `references.json`,
notes `notes/*.md`). Le clone de l'atelier n'a aucun fichier extrait : on le lit dans `origin/main`, par Git, sans
rien y écrire (ni `checkout`, ni `pull`, ni `worktree`).

```
git -C C:\Users\edoua\gw\projects\foundry-atelier\repo fetch origin
git -C C:\Users\edoua\gw\projects\foundry-atelier\repo show origin/main:CLAUDE.md
```

Les autres fichiers se lisent de même (`show origin/main:references.json`, `show origin/main:notes/argon.md`).
Si `fetch` échoue, lire quand même `origin/main` et le signaler : il peut être en retard.

Une connaissance nouvelle sur Foundry, Argon ou le système Cosmere : la signaler par une issue dans
`Duncan-Idaho/foundry-atelier`.

## Développement

```
npm ci
npm run build      # le module, dans dist/
npm run typecheck
npm run lint       # npm run format pour corriger
npm test
npm run test:e2e   # banc dans Foundry, sur le poste seulement (licence) : voir « Essai dans Foundry »
```

- Vite, une entrée (`src/main.ts`) ; `dist/` est le dossier du module.
- Compendiums : un JSON par document dans `packs-src/<pack>/`, compilé en `dist/packs/<pack>` par le build.
- Tests Vitest dans `tests/**/*.test.ts` ; `tests/build.test.ts` construit le module et le charge avec une doublure.
- Textes de l'interface dans `lang/en.json` et `lang/fr.json`, mêmes clés, préfixées par l'identifiant du module.
- Classes CSS propres au module : préfixe `cac-`.
- Foundry V13 est la version de travail ; rien qui casse en V14 (note `notes/foundry.md` de l'atelier).
- Système `cosmere-rpg` 3.0.0 minimum ; vérifier dans les clones de l'atelier (tag du manifeste) que ce qu'on utilise
  existe. Ne jamais recopier de code du système ni de Foundry : les citer (fichier, ligne).

### Versions visées

Le banc vise la **dernière release** de chaque module de Duncan-Idaho dont ce module dépend (aujourd'hui : le fork
d'Advanced Encounters, résolu à chaque lancement par l'API des releases). Quand l'un d'eux publie, une issue de ce
dépôt aligne le banc, le rejoue et publie si le code a dû changer ; sinon, pas de release vide, et l'issue le dit.

### Architecture

- Une fonction par dossier `src/features/<fonction>/` : `register()` (ses réglages, au hook `init`), `isActive()` et
  `onRenderCard(message, html)`.
  Elle s'inscrit dans le registre `src/features/index.ts` (`<fonction>: import * as …`).
- Un **seul** enrobage de `CONFIG.ChatMessage.documentClass.prototype.renderHTML`, posé au hook `setup`, passe chaque
  carte rendue aux fonctions actives. Le hook `renderChatMessageHTML` ne suffit pas : Foundry l'appelle dans
  `ChatMessage#renderHTML`, avant que la classe du système n'ajoute ses sections (dont celle des cibles). Constat
  détaillé, avec les sources : foundry-atelier#51.
- Ce qui change un **jet** (avantage, désavantage, seuil d'opportunité, message) passe par `src/roll-sources/` : une
  fonction y apporte ses sources (`addRollProvider`) et les montre sur la carte (`showSources`) ; elles s'y combinent
  en un seul point. De même, `src/focus-cost.ts` pour les coûts en focus. Les états d'un acteur se lisent par
  `src/features/conditions/state.ts`.
- Les autres modules passent par `src/api.ts` (`game.modules.get(…).api`) et le hook
  `cosmere-advanced-cards.collectRollSources` : noms publics, décrits dans le README, à ne pas changer sans l'humain.
- Une méthode ou un accesseur de Foundry ou du système s'enrobe par `src/wrap.ts` (libWrapper s'il est installé).
- Une erreur d'une fonction est journalisée et n'empêche ni le rendu ni les autres fonctions.

### Essai dans Foundry

`npm run test:e2e` construit le module, monte une instance neuve de l'atelier (`cac-e2e-<empreinte du dossier>`,
scripts extraits d'`origin/main` par `git archive`), peuple le monde par l'API, joue `tests/e2e/*.spec.ts` (MJ puis
joueur, geste réel) et arrête le serveur par son pid. Pas en CI (licence) : **le rejouer sur `main` à jour avant une
release**. Méthode : `notes/methode-essais.md` de l'atelier.

- `E2E_KEEP=1` laisse le serveur en marche ; `FOUNDRY_SECRETS_FILE` désigne le fichier de licence à la première
  activation ; en échec, la trace est dans `test-results/` (`npx playwright show-trace`). Première fois sur un poste :
  `npx playwright install chromium`.
- `E2E_LIBWRAPPER=1` active libWrapper (que l'instance de l'atelier installe) : rejouer le banc avec et sans quand on
  touche à un enrobage.
- `E2E_HANDBOOK_MODULE` désigne le dossier du Stormlight Handbook (sous licence : un dossier installé sur le poste,
  jamais copié dans le dépôt) : `shardblade-injury.spec.ts` l'active le temps de l'essai et est sauté sans lui.
- Advanced Encounters : le banc installe par défaut la **dernière release** du fork `Duncan-Idaho/cosmere-advanced-encounters`
  (`tests/e2e/encounters.ts` : zip téléchargé dans un cache, somme SHA-256 vérifiée contre celle de GitHub). Il prend la
  place de l'amont. `E2E_ENCOUNTERS_MODULE=<dossier>` essaie à la place un fork construit ; `E2E_ENCOUNTERS_MODULE=upstream`
  joue avec l'amont, qui n'a pas l'API des actions réservées : variante gardée pour le rappel seul de
  `stances-encounters.spec.ts`, la réaction de Vine de `stance-reactions.spec.ts` y est sautée (#96). Rejouer les deux
  quand on touche à cette API.
- Une fonction visible en jeu a au moins un essai qui la déclenche comme le joueur ; chaque essai qui change le monde
  le restaure.

À la main, après `npm run build` : extraire les scripts de l'atelier (voir son `CLAUDE.md`), puis
`instance.ps1 lancer -Nom <nom> -Module <worktree>\dist`, et `arreter` ou `supprimer` à la fin. Jamais les données
Foundry de l'humain ni `link-foundry.ps1`. Licence de test : secrets du coffre du projet (`secrets list`,
`secrets write`), jamais lus ni écrits dans le dépôt.
