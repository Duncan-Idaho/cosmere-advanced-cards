# Cosmere Advanced Cards

Module Foundry VTT `cosmere-advanced-cards` : base des enrichissements des cartes de jet et des actions du système
Cosmere RPG, chaque fonction activable dans les réglages. Première fonction : ouvrir automatiquement la section des
cibles des cartes de jet. Il exige Cosmere Enhanced System (« le socle »), qui tient les règles des états, des postures et
des actions ; ce module tient l'expérience : cartes, boutons, fenêtre de jet, fenêtre des coûts. Pas de repli sans lui. Le
suivi du travail est dans les issues GitHub.

@.claude/contract.md

## Versions visées

| Dépendance | Version | Source |
| --- | --- | --- |
| Foundry VTT | 13.351 et 14.371 | code non public |
| Système `cosmere-rpg` | 3.2.2 (minimum déclaré 3.0.0) | `the-metalworks/cosmere-rpg`, tag `release-3.2.2` ; en V14, le système porté `3.2.0.1` que sert le banc |
| libWrapper (facultatif) | 1.13.5.1 | `ruipin/fvtt-lib-wrapper`, tag `v1.13.5.1` |
| Cosmere Enhanced System (exigé) | 1.21.0 au moins ; le banc prend la dernière release | `Duncan-Idaho/cosmere-enhanced-system` |
| Advanced Encounters (facultatif) | dernière release du fork | `Duncan-Idaho/cosmere-advanced-encounters` |

Lire le code d'une dépendance dans son dépôt public, à son tag (clone hors de ce dépôt), jamais sa branche principale.
Le banc vise la **dernière release** de chaque module de Duncan-Idaho dont ce module dépend (aujourd'hui : le
socle et le fork d'Advanced Encounters, que l'instance du service sert à leur dernière release, relevée une fois par jour :
la sortie du banc dit laquelle). Quand l'un d'eux publie, une issue de ce
dépôt aligne le banc, le rejoue et publie si le code a dû changer ; sinon, pas de release vide, et l'issue le dit.

Une connaissance nouvelle qui servirait au-delà de ce module (Foundry, système, modules tiers) se fait savoir
aussitôt par l'outil `remonter` du gouverneur (skill `remontee`) : un sujet par appel, compréhensible seul.

## Développement

```
npm ci
npm run build      # le module, dans dist/
npm run typecheck
npm run lint       # npm run format pour corriger
npm test
npm run test:e2e   # banc dans Foundry, sur le poste seulement : voir « Bancs »
E2E_GENERATION=14 npm run test:e2e   # la même suite sur Foundry 14 (Bash)
```

- Vite, une entrée (`src/main.ts`) ; `dist/` est le dossier du module.
- Pas de compendium : les actions du module sont dans celui du socle (`ces-*`).
- Le socle est aussi une dépendance de développement (son archive au tag) : ses types pour `src/` (`import type`
  seulement, jamais son code), ses vraies règles pour la doublure des tests (`tests/ces-double.ts`).
- Tests Vitest dans `tests/**/*.test.ts` ; `tests/build.test.ts` construit le module et le charge avec une doublure.
- Textes de l'interface dans `lang/en.json` et `lang/fr.json`, mêmes clés, préfixées par l'identifiant du module.
- Classes CSS propres au module : préfixe `cac-`.
- Foundry V13 est la version de travail ; rien qui casse en V14.
- Système `cosmere-rpg` 3.0.0 minimum ; vérifier dans son code, au tag visé, que ce qu'on utilise existe. Ne jamais recopier de code du système ni de Foundry : les citer (fichier, ligne).

### Architecture

- Une fonction par dossier `src/features/<fonction>/` : `register()` (ses réglages, au hook `init`), `isActive()` et
  `onRenderCard(message, html)`.
  Elle s'inscrit dans le registre `src/features/index.ts` (`<fonction>: import * as …`).
- Un **seul** enrobage de `CONFIG.ChatMessage.documentClass.prototype.renderHTML`, posé au hook `setup`, passe chaque
  carte rendue aux fonctions actives. Le hook `renderChatMessageHTML` ne suffit pas : Foundry l'appelle dans
  `ChatMessage#renderHTML`, avant que la classe du système n'ajoute ses sections (dont celle des cibles).
- **Le socle** se lit par `src/ces.ts` (`ces()`, `onCes`), jamais en direct. Son annonce `rule` arrive chez un seul
  client, celui qui joue la règle (souvent un joueur, qui n'a pas le droit de changer la carte d'un autre) ; `turn`, chez le
  MJ actif. Un geste marche sans MJ connecté, sur les personnages de qui le fait : l'essayer par `withoutGm`. Aucune table d'état ou de posture ici, aucune fin d'état, aucune greffe de fiche ; un réglage dit
  « afficher cette carte », jamais « appliquer cette règle ».
- Ce qui change un **jet** (avantage, désavantage, seuil, bonus, pénalité, message) passe par `src/roll-sources/` : une
  fonction y apporte ses sources (`addRollProvider`) et les montre sur la carte (`showSources`) ; elles s'y combinent
  en un seul point. Celles du socle y entrent par `ces.ts`, une par une, avant combinaison : ne pas prendre son total. De
  même, `src/focus-cost.ts` pour les coûts, ceux du socle par `src/ces-costs.ts`.
- Une cible Braced parmi d'autres pénalise toute l'attaque (décision de l'humain, #137) : `ces.ts` compte cette entrée
  `partial` (le socle 1.6.0 la compte aussi dans son résultat net, qu'on ne lit pas), et la carte donne le premier dé.
- Les cartes des règles sont dans `src/features/rule-cards/` ; envoi, boutons et suivi communs dans `src/cards.ts`.
- Une carte se redessine par `redraw` (`src/cards.ts`), jamais par `ui.chat.updateMessage` : Foundry ajouterait au journal d'un
  joueur une carte chuchotée au MJ. Un essai de secret lit le journal affiché, pas `message.visible`.
- Les autres modules passent par `src/api.ts` (`game.modules.get(…).api`) et le hook
  `cosmere-advanced-cards.collectRollSources` : noms publics, décrits dans le README, à ne pas changer sans l'humain.
- Une méthode ou un accesseur de Foundry ou du système s'enrobe par `src/wrap.ts` (libWrapper s'il est installé).
- Une erreur d'une fonction est journalisée et n'empêche ni le rendu ni les autres fonctions.

## Bancs

Kit de banc copié tel quel dans `tests/e2e/kit/` (version dans `VERSION`, guide complet dans `BANCS.md`) ; on ne le modifie
pas ici : un écart se signale par l'outil `remonter`, et une nouvelle copie arrive par une issue de ce dépôt.

`npm run test:e2e` construit le module et joue les essais Playwright, en MJ et en joueur, par le **service de bancs** du
poste : il tient la file d'attente, lance une instance Foundry prête, la suit et la nettoie. Le banc ne lance jamais Foundry
lui-même. Sans service ou sans jeton : « banc en jeu non disponible », et rien d'autre (pas de repli). Pas dans la CI :
**le rejouer sur `main` à jour avant une release**. `npx playwright install chromium` au besoin. Environnement (jamais dans
le dépôt) : `FOUNDRY_BANCS_JETON`, seul requis ; adresse `127.0.0.1:47300`, sauf `FOUNDRY_BANCS_URL` ou
`FOUNDRY_BANCS_PORT`.

### Quand un essai e2e est justifié

Seulement pour le **geste réel** (clic, menu, fiche) et ce que seul un vrai client Foundry montre (rendu, sockets entre MJ
et joueur). La logique pure va dans **Vitest**. Une fonction visible en jeu a au moins un essai qui la déclenche comme le
joueur.

### Mise en place dans ce module

- `playwright.config.ts` : un seul worker (un banc = un monde), reporter du kit, traces gardées en échec, canevas sur la
  carte graphique (`launchOptions`), un **projet par liste de modules** (`GROUPS` de `modules.ts`). Changer les modules
  actifs recharge les pages : les essais de même liste sont joués ensemble. Un essai qui demande d'autres modules porte
  leur étiquette (`{ tag: '@encounters' }`, `@handbook`, `@api`) ; sans étiquette, il se joue avec notre module seul.
- `global-setup.ts` : `miseEnPlace` du kit, puis le monde d'essai (`seed.ts`).
- `fixtures.ts` : `gm` et `player`, une connexion de chaque **par worker**, avec le canevas. Après chaque essai, aucune
  erreur de console ne doit venir de notre module, dans chaque session ouverte ; une erreur connue d'un autre module se
  déclare par `knownErrors.push('…')`, avec la raison.
- `bench-module/` (`cac-banc`, toujours actif) : attente du repos (`repos.mjs`, copie du kit, vérifiée par
  `tests/kit.test.ts`) et remise à zéro. `test-module/` (`cac-essai`) : un autre module, vu de notre API.
- **Advanced Encounters** et **le socle** (toujours actif) : ceux que sert l'instance (le fork, à sa dernière release) ; le
  banc ne télécharge rien. `E2E_ENCOUNTERS_MODULE=<dossier>` et `E2E_SYSTEM_MODULE=<dossier>` en lient un autre à la place
  (module construit, autre release décompressée), copié pour ce lancement, et la mise en place échoue si ce n'est pas lui
  qui est dans l'instance. Pour jouer avec l'amont, sans l'API des actions réservées (les essais qui la demandent sont
  alors sautés ou réduits au rappel, #96), télécharger l'original `posadist-revolution/cosmere-advanced-encounters` dans
  `.cache/` et donner ce dossier. Rejouer les deux quand on touche à cette API.
- La version servie peut être en retard sur la dernière release (relevé quotidien ; en V14, le 2026-12-29, un socle trop
  ancien pour que le module s'active). La ligne `[banc] modules actifs` la dit : au besoin, décompresser la release voulue
  dans un dossier ignoré de git et le donner par `E2E_SYSTEM_MODULE`.
- Le monde d'essai part de toutes les règles du socle en manuel ; un essai choisit l'auto par `setAutomation`
  (`rules.ts`), et attend la file du socle par `rulesSettled`. `alone.spec.ts` démarre le module et le socle sans
  `cac-banc`.
- `E2E_LIBWRAPPER=1` active libWrapper dans tout le banc : rejouer avec et sans quand on touche à un enrobage.
- `E2E_GENERATION=14` : Foundry 14, système porté. À rejouer avec le banc V13 avant une release. Différences rencontrées :
  monde en pause à l'ouverture, saisie du chat en `<prose-mirror>`, jetons déplacés par WASD (les flèches ne bougent que la
  vue), `core.messageMode` à la place de `core.rollMode`.
- Le Stormlight Handbook est dans l'instance, en V13 et en V14, sous licence : rien de son contenu dans le dépôt.
- **Recette par l'humain** : `npm run build`, puis `node tests/e2e/recette.mjs tests/e2e/recettes/<issue>.json`, en arrière-plan
  (Foundry 14, vrai Handbook, Advanced Encounters ; `E2E_SYSTEM_MODULE` comme pour le banc). Guide : `BANCS.md`, « Recette ».

### Remise à zéro et attentes

- Un essai ne restaure rien lui-même. Après chacun, `bench-module/bench.js` rend aux personnages, aux jetons et aux réglages
  du module et du socle (et à la scène sa vision et son éclairage) l'état relevé à la fin de la mise en place, supprime ce qui a été ajouté, et remet dans chaque page les dés, les
  cibles, la sélection, la vue et la barre latérale ; le kit ferme fenêtres et combats. Ce qui sort de là (un utilisateur
  créé, une autre session) se défait dans l'essai, par `finally`.
- **Jamais d'attente fixe** : une assertion qui réessaie, ou, pour vérifier que « rien ne se passe »,
  `settled(page du geste, page qui observe)` (`foundry.ts`), qui compte aussi les minuteries de regroupement du module.
- Un dialogue ou une fiche se ferme en s'animant : attendre qu'il ait disparu avant d'en ouvrir un pareil.
- Une course que la lenteur cachait se corrige par une attente d'état, jamais par une pause.

### Pendant le travail et avant la PR

- Pendant le travail : `npm run build`, puis un sous-ensemble (`npx playwright test --grep "<motif>"`, `--project base`).
- Avant la PR : le banc complet, en arrière-plan.
- Suivi, avec l'en-tête `Authorization: Bearer <jeton>` : `GET /suivi/encours`, `/suivi/<nom>`, `/suivi/termines`, `/etat`.
- Échec : `npx playwright show-trace test-results/<essai>/trace.zip`.
