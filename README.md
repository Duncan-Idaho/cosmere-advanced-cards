# Cosmere Advanced Cards

Enhancements for the roll and action chat cards of the [Cosmere RPG](https://github.com/the-metalworks/cosmere-rpg)
system for Foundry VTT. Each enhancement can be turned on or off in the module settings.

> [!WARNING]
> **AI notice:** this module is written by an AI (Claude), under human direction.

## About this module

A personal module, shared publicly in case it helps someone else. It is written with AI assistance and developed separately: it is not affiliated with The Metalworks or with any community module, and it does not aim to replace any of them. No contributions or requests are sent to those projects.

## Features

- **Open the targets section of roll cards automatically**, for the GM only (default), for everyone, or for nobody (the
  system's behaviour), chosen by the GM in the module settings. A click still closes the section.
- **Split the recovery die between health and focus**, after *Recover* or a short rest: a panel under the roll applies
  the split to the character, up to their maximums. It replaces the apply buttons of the *Recover* card, so the
  character is not healed twice. On by default. The panel is shown to the owner of the character who rolled, and to the
  GM.
- **Reroll the plot die alone** (on by default): hovering a card with a plot die shows an icon next to the total, which
  rerolls only that die, for talents such as *Opportunist*. It is independent of the system's advantage and
  disadvantage icons. The same card is updated: total, opportunities, complications, targets and focus
  buttons follow; the d20 and damage stay; the old result remains in the roll details, marked as rerolled. Shown to the
  author of the roll and to the GM. Focus already given or taken by a button is not reverted.
- **Focus buttons on cards**, enabled by default: +1 when a roll has an opportunity, -1 when it has a complication, and
  -1, -2 or -4 when the card has targets (resisting influence; -2 and -4 can be turned off in the module settings). The
  buttons sit with the system's: in the damage section of an attack card, under the total of a skill test, under the
  result of a plot die rolled on its own. Nothing is applied without a click. Like the system's apply buttons, they act on the tokens chosen by the *Apply Buttons* setting
  (selected tokens by default), and holding the system's *skip dialog* key (Alt) while clicking asks for a modifier.
- **Stances** (on by default): the token shows the icon of the active stance's effect (Foundry 13; a stance without an
  effect has no icon), and deleting a combat ends the stances of its combatants, as *End Stance* does. The second part
  can be turned off on its own. Stances also change rolls (can be turned off on its own):
  - **advantage** for Flame (Intimidation tests), Iron (Insight) and Wind (Agility). It is placed on the d20 in the roll
    window, where a click on the dice moves or removes it; without a window it is applied to the roll. It cancels a
    disadvantage; if the d20 already has an advantage, you are invited to pick another die;
  - **Blood**: the opportunity threshold of the d20 is lowered by 2 for attacks and tests of physical skills. A box in
    the roll window turns it off for one roll.
  In **Vigilant Stance** (can be turned off on its own), *Dodge* and *Reactive Strike* cost 1 less focus: the system's
  consumption window shows the reduced cost and why, and you can still uncheck it. The item keeps its normal cost. A
  chat message says that switching from Vigilant to another stance is free.
- **Conditions** (on by default, one setting): some conditions change tests by default, and the roll window and the
  card say why; a click on the dice changes it.
  - *Restrained*: disadvantage on all tests (remove it for a test to escape);
  - *Empowered*: advantage on all tests;
  - *Disoriented*: disadvantage on Perception tests; on other tests, a note that the GM decides;
  - *Brace*: using the action puts a *Braced* effect on the character (a message recalls that cover within 5 feet is
    required, or that *Prone* allows it without cover; nothing is blocked). Attacks against a braced target get a
    disadvantage, removable, with a note that it only holds against attacks from the other side of the cover. Attacking,
    moving the token or the end of the combat ends it;
  - *Enhanced*: the attribute bonus it grants (`system.attributes.<attr>.bonus`) counts in `@attr.<attribute>` of
    talent, action and weapon formulas; defenses and maximums stay on the attribute value;
  - *Prone* targets: advantage on a melee or unarmed attack when every target is prone; a note when only some are, or
    on a ranged attack, or when a target is out of reach (a thrown weapon). Reach is 5 ft, more with the *reach* trait
    or a “reach” written in the action. Actions without a weapon (adversary attacks) carry no attack type: reach and
    distance decide, and a description that only mentions a range gets a note only. Hidden tokens never count;
  - *Focused*: an action that costs focus costs 1 less, never below 0, on top of *Vigilant Stance* and the off-hand
    cost. The consumption window says why; when you choose the amount, enter the reduced one.
- **Conditions with a value** (on by default): placing *Afflicted* (damage and type), *Enhanced* or *Diminished*
  (amount and attribute) or *Depleted* (power) by hand, from the actor sheet or the token HUD, asks for the value.
  Clicking an active one adds another or removes the checked ones. *Enhanced* and *Diminished* change the attribute
  bonus; with the Advanced Encounters fork, *Afflicted* damage is taken at the end of the turn; *Depleted* has no
  automated effect yet. Actions, items, macros and other modules apply conditions as before.
- **Afflicted button on power cards** (on by default): when the text of the action used announces *Afflicted*, the card
  gets a button, for the GM and the owner of the caster, that places the condition with its amount and type, as above.
  With an attack roll, on the targets hit (a graze places nothing); otherwise on the targeted tokens. Ranks and surge
  modifiers are computed on the caster, a missing type is asked (*vital* proposed), and an option paid with 1 focus
  debits it. Nothing is placed without a click. The GM applies it for a player who does not own the target.
- **Stance position reminders** (on by default, part of *Stances*): in combat, Flamestance and Windstance remind the
  player and the GM of the free action when token positions seem to allow it, once per round. When an enemy in reach of a
  character in Stonestance attacks one of their allies, the GM and the attacker are told about the surcharge. Reach is
  read from token distances (one square, two with a *reach* weapon); nothing is blocked, and only the Stonestance
  surcharge below is counted.
- **With the Advanced Encounters fork** (1.3.1.6 or later, optional): the Flamestance or Windstance reminder has a button
  that reserves one action until the character's next turn, for *Gain Advantage* (Flame), *Disengage* (Wind) or an attack
  against an enemy named by the reminder (targeting nobody is accepted). Leaving Vigilant Stance for another stance uses
  no action in the tracker. When an enemy in reach of a character in Stonestance targets one of their allies and
  attacks, the tracker counts one more action (can be turned off on its own; one extra action even with several
  characters in Stonestance).
- **Determined** (part of the *Conditions: rolls* setting, on by default): the card of a test rolled by a character with
  the condition has a button for the author of the roll and the GM. Use it when the test failed: it adds an opportunity
  to the card (with its +1 focus button) and removes the condition from the character, once. If the condition is already
  gone, nothing is added.
- **Raise the stakes** (on by default): the roll window of *Cheap Shot* and *Subtle Takedown* opens with *Raise the
  Stakes* checked; you can still uncheck it. It applies to the Handbook actions: the system's own ones open no roll
  window in 3.1.2. A roll made without the window (skip-dialog key) is not changed.
- **Off-hand Strike** (on by default): a *Strike* with the weapon held in the off hand costs 2 focus, 1 with its
  *Offhand* trait when active. The cost is added by default to the system's consumption window, with the reason; you
  can change the amount or uncheck it. Only the weapon's *Strike* is concerned: if you use it as a *Reactive Strike*,
  uncheck the cost. *Unarmed Attack* has no hand in the system, so it costs nothing.
- **Roll window: chat roll mode** (on by default): the system's roll window has no roll mode field and always made the roll
  public. A roll validated through it (skill test, attack, action with a test) now takes the mode chosen under the chat
  (public, private GM, blind, self), or the explicit mode it was given. Rolls without the window (Alt-click) are unchanged.
- **Stance reactions** (on by default): when an attack card targets a character in a stance, a button reminds its owner
  and the GM of the reaction and launches it, never on its own. Ironstance: after a miss, *Reactive Strike* against the
  attacker. Vinestance: after a melee attack, an Athletics test against the attacker's Cognitive defense; on a success,
  the card offers the focus loss (pushing is done by hand, and the card says how far). The attack is compared with the Physical defense. With
  the Advanced Encounters fork (1.3.1.9 or later), only while an ordinary reaction is left, and the Vine test counts it.
  Without that API, the test is launched and the reaction is counted by hand.
- **Conditions on rolls** (on by default): the *Exhausted* penalty, added up over the character's effects, is taken off
  the result of skill, item and attack tests, which never goes below 0. It shows in the roll formula and on the card; a
  box in the roll window, checked by default, turns it off for one roll. Damage and injury rolls are not concerned.
  After a long rest, the level of *Exhausted* drops by 1 (the effect placed directly on the character, the highest
  one), and the condition is removed at 0; a message says so. A cancelled rest or a short rest changes nothing.
- **Injury effects** (on by default): the *Apply Injury* arrow of an injury card (GM, or whoever rolled it) adds the
  system's injury with its duration, type and icon, rolls the effects table and puts the matching condition *in the injury*:
  removing the injury removes the condition, and levels of *Exhausted* add up. A card says what was added. One injury per
  card. Death has no effect roll: the injury holds the *Dead* condition; "one hand only" adds the injury without a condition. To choose the effect yourself,
  create the injury on the sheet instead.
  A setting decides whether *Surprised* from an injury lasts as long as the injury (default) or comes at the start of
  each combat until the end of the character's first turn (of the first round without Advanced Encounters). The system does not count days down: change the duration on the sheet.
- **Surprised weapons** (stow by default): when a combat starts, the weapons held in hand by a *Surprised* player character are stowed and a message says which (*Interact* draws them again); adversaries get a reminder only. Setting: stow / reminder only / nothing. A *Surprised* received later does not touch weapons.
- **Shardblade injury roll** (on by default, needs the Stormlight Handbook): a second button next to the injury roll,
  on the actor sheet and on the card of a character at 0 health, rolls the injury on the Handbook's Shardblade injury
  table, without the target's deflect. The card is the system's, so its arrow and the effects above work as usual. On
  the card of a character at 0 health, one roll per card, whichever button is used. Nothing from the Handbook's text is
  copied into the module.
- **Heal with Medicine** (on by default):
  - an action, **Treat (Medicine)**, in the module compendium: 2 focus, a DC 15 Medicine test, and a healing button on
    the card that restores as much health as the healer's ranks in Medicine. Without a rank in Medicine, the actor sheet
    does not offer it. It is added along with the system's *Basic
    Actions Pack*; characters that already have their actions get it by dragging it from the compendium. To treat
    yourself, target your own token before using it: the test has a disadvantage.
    On a failed test the button is greyed out and marked *Failure*, but still heals: the GM can override the test.
  - the same button for the **Field Medicine** talent: one roll of the target's recovery die, plus the ranks in
    Medicine on a success.
    With the **Resuscitation** talent, using it on an Unconscious or *Dead* target (targeted token) costs 3 focus,
    raises the DC by 5 for each injury beyond the first, and the button then accepts that target (on a failure nothing
    changes). On a success a dead character returns to life: *Dead* is removed (the fatal injury stays on the sheet),
    the combatant is no longer defeated, and the health is restored. The rule only allows it within as many rounds of
    the death as ranks in Medicine: the module does not track this, the card recalls it. Without the talent,
    Unconscious targets are still refused.

  Like the system's own buttons, the healing button applies to the tokens chosen by the system setting (by default the
  selected ones): the player who clicks must own the character healed, otherwise the GM clicks.

- **Stand Up** (on by default): when a character becomes Prone, the module adds the **Stand Up** free action to their
  sheet, and removes it once they are no longer Prone; adversaries do not get it. It can be dragged to the hotbar while
  the character is Prone: the macro keeps working after later falls (clicking it while standing raises a Foundry error).
  Using it creates no roll and no action card. In a started combat with Advanced Encounters (Duncan-Idaho's fork,
  1.3.1.19 or later) it does what the tracker's *Stand up* button does, and only warns when a condition forbids moving.
  Otherwise (no Advanced Encounters, the upstream module, outside combat, or its conditions turned off) it removes Prone
  and whispers to the owners that speed is reduced by 5 feet until their next turn; nothing is counted down.
- **Health at 0** (on by default): when a player character drops to 0 health (damage, sheet or token bar), a card
  seen by the owner and the GM offers **Unconscious**, which also sets Prone, and the **injury roll**, made once per
  card. Damage taken at 0 health brings the card back with the injury roll only. The card shows the conditions already
  set or ignored by immunity, and its buttons are disabled once health is above 0 again. Nothing applies without a
  click.
  Back above 0 (healing, undone damage, sheet), if Unconscious is still set, a small card with the same visibility
  offers **Remove Unconscious**, usable once. Prone stays.
  Every NPC gets the same card, seen by the GM only, as are the injury roll made from it and the card of its effect. It also offers **Defeated**,
  which marks the combatant and puts the *Dead* condition on the token as a small icon, like other conditions (the icon
  alone outside combat). Each unlinked token has its own card. The system's damage messages are unchanged.

Requires Foundry VTT 13 or later and the Cosmere RPG system 3.0.0 or later. Tested on Foundry 13.351 and, with a ported
build of the system (3.2.0.1, the official system has no Foundry 14 release yet), on Foundry 14.371. Features that need
a premium book have not been tested on Foundry 14.

Nothing here is needed to play. If [libWrapper](https://github.com/ruipin/fvtt-lib-wrapper) is installed and active,
the module registers its method wrappers through it; otherwise it wraps them itself.

### API

`game.modules.get('cosmere-advanced-cards').api` is set at the `init` hook of this module: use it from `setup` or later.
An `id` identifies your registration (your module id, for instance); registering it again replaces it.

```js
Hooks.once('setup', () => {
  const api = game.modules.get('cosmere-advanced-cards')?.api;
  if (!api) return;

  // Sources added to every skill, item and attack roll made with an actor.
  api.addRollSource('my-module', ({ actor, skill, isAttack, opportunity, item }) =>
    actor.statuses.has('blessed') ? [{ name: 'Blessed', mode: 'advantage' }] : [],
  );

  // A focus cost changed before the system's consumption window. Return null to leave it as it is.
  api.addCostRule('my-module', (item, actor, consumption) =>
    item.system.id === 'dodge' && consumption.length
      ? {
          consumption: consumption.map((entry) =>
            entry.clone({ value: { min: 0, max: 0 } }),
          ),
          reason: `${actor.name} dodges for free.`,
        }
      : null,
  );
});
```

- A **roll source** has a `name` shown to the player, and any of: `mode` (`'advantage'` or `'disadvantage'`),
  `opportunity` (a new opportunity threshold for the d20; the lowest wins), `penalty` (taken off the result, never below
  0) and `message` (a translation key or a text; `{name}` is replaced). The sources are explained in the roll window and
  on the card.
- A **cost rule** receives the item, the actor, the consumption entries as the previous rules left them, and those
  rules' changes. It returns `{ consumption, reason, preset? }`: the new entries (the system's consumption models; do
  not modify the ones received, clone them), the text shown in the window, and optionally `{ index, amount }`, the
  amount to fill in for an entry the player can change. `addCostRule(id, rule, { last: true })` runs it after the others.
- `api.currentStance(actor)` returns the actor's active stance (`'flamestance'`, `'vigilant-stance'`…) or `null`.

### Hook

`cosmere-advanced-cards.collectRollSources(context, sources)` is called each time the sources of a roll are gathered,
including when there is none. `context` is `{ actor, skill, isAttack, opportunity, item }`. `sources` lists what this
module and the others bring, each with `from`, the feature (`'stances'`, `'conditions'`…) or `'api:<id>'` that brought
it: you can read it (to react when a condition changes a roll), add sources or remove some. It is synchronous.

```js
Hooks.on('cosmere-advanced-cards.collectRollSources', ({ skill }, sources) => {
  if (skill === 'prc') sources.push({ name: 'Fog', mode: 'disadvantage' });
});
```

## Installation

In Foundry, open *Add-on Modules* → *Install Module* and paste the manifest URL:

```
https://github.com/Duncan-Idaho/cosmere-advanced-cards/releases/latest/download/module.json
```

Then enable the module in your world. Changes are listed in the [release notes](CHANGELOG.md).

## License

MIT.
