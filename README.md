# Cosmere Advanced Cards

Enhancements for the roll and action chat cards of the [Cosmere RPG](https://github.com/the-metalworks/cosmere-rpg)
system for Foundry VTT. Each enhancement can be turned on or off in the module settings.

It needs [Cosmere Enhanced System](https://github.com/Duncan-Idaho/cosmere-enhanced-system) (1.21.0 or later), which holds
the rules: what conditions and stances change, when they start and end, and which of these rules are applied by
themselves. This module holds the experience: cards, buttons, roll window, cost window.

> [!WARNING]
> **AI notice:** this module is written by an AI (Claude), under human direction.

## About this module

A personal module, shared publicly in case it helps someone else. It is written with AI assistance and developed separately: it is not affiliated with The Metalworks or with any community module, and it does not aim to replace any of them. No contributions or requests are sent to those projects.

## Upgrading from 0.5.8 or earlier

1. **Back up your world.** Cosmere Enhanced System converts old data at its first launch; this cannot be undone.
2. Install Cosmere Enhanced System **and** the new version of every module of the family you use (Advanced Encounters
   2.0, Encounter HUD) **before** relaunching the world: older versions would apply the same rules twice, and are declared
   incompatible.
3. Launch the world once as GM. The settings you had for the rules are taken over by Cosmere Enhanced System.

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
  -1, -2 or -4 when the card has a roll and targets (resisting influence; -2 and -4 can be turned off in the module settings). The
  buttons sit with the system's: in the damage section of an attack card, under the total of a skill test, under the
  result of a plot die rolled on its own. Nothing is applied without a click. Like the system's apply buttons, they act on the tokens chosen by the *Apply Buttons* setting
  (selected tokens by default), which their tooltips name, and holding the system's *skip dialog* key (Alt) while
  clicking asks for a modifier. Hovering an opportunity or complication symbol says what it can do.
- **Stances** (on by default): the token shows the icon of the active stance's effect (a stance without an effect has no
  icon). What the stance changes to a roll is placed in the roll window and explained on the card (can be turned off on
  its own): an advantage goes on the d20, where a click on the dice moves or removes it; without a window it is applied to
  the roll. It cancels a disadvantage; if the d20 already has an advantage, you are invited to pick another die. A lowered
  opportunity threshold has a box that turns it off for one roll. Costs changed by a stance (*Vigilant Stance*) show in
  the consumption window with the reason; the item keeps its normal cost. A chat message says that switching from
  Vigilant to another stance is free.
- **Conditions** (on by default, one setting): what conditions and effects change to a test or a cost, as told by Cosmere
  Enhanced System, is placed by default in the roll and consumption windows, and the card says why. A click on the dice
  changes it; a penalty (*Exhausted*) has a box that turns it off for one roll, and never takes the result below 0.
  - Conditions of the targets count for an attack. When only some targets are *Prone*, a note says which. When only some
    are *Braced*, the whole attack has the disadvantage: the card names them and gives the total of the **first die
    rolled**, for the GM to use against the other targets. Hidden tokens never count.
  - *Enhanced*: the attribute bonus it grants (`system.attributes.<attr>.bonus`) counts in `@attr.<attribute>` of
    talent, action and weapon formulas; defenses and maximums stay on the attribute value.
- **End of state durations** (on by default): when a state with a duration ends, a chat message says
  so, with an undo (the state then comes back without a duration). The duration itself comes from Cosmere Enhanced
  System, which puts it when the state is applied and counts it (on Foundry 13, from version 1.9.0).
- **Rule cards** (on by default): Cosmere Enhanced System applies its rules manually or automatically, as you set there.
  - *Manual*: a card seen by the owner and the GM has a button for the effect of an injury, a return to life, and what an
    action applies or removes (*Brace*, *Stand Up*, conditions announced by a power). The button works after a reload. Without a GM connected, it works for the
    player's own characters.
  - *Maintaining an action* (Cosmere Enhanced System 1.22.0, rule *action.maintain*): on the turn an effect ends, set to
    manual, the card has a **Maintain** button that uses the action again, for whoever clicks. Without a click, the effect
    ends with that turn. The button is greyed out once the action has been used, from the card or from the sheet. In
    automatic, Cosmere Enhanced System offers it in its own window.
  - *What an action places on a target*: when it depends on the roll and deals no damage, only the GM, who sees whether it
    hit, has the button for a target the player does not own. The card then says which condition is on whom, with an
    **Undo** per target for the player and the GM, at any time: it corrects a mistake or lets go of a hold.
  - *Conditions placed on a hit, or a hit or graze*, by an action that deals damage: a target counts once damage from the
    attack card is applied to it (heart buttons, not healing), as a graze if the card is on *Graze*. The attack total is
    not read. With **Conditions when damage is applied** (on by default) the condition is placed at once; off, the card
    lists the targets and its button places it, as often as new targets are served.
  - *Automatic*: a card says what was done: end of *Surprised*, investiture refilled by *Empowered*, end of *Empowered* and
    level of *Exhausted* at a rest, injury completed. An undo button is there when it is simple. A hidden combatant is
    announced to its owners and the GM only.
  - When the damage of *Afflicted* cannot be read, a reminder asks for it to be applied by hand.
- **Infusions** (on by default): the card of an action that infuses (as described in Cosmere Enhanced System) has an
  **Infuse** button for its author and the GM. The points are those paid when the action was used.
  - A window asks who and what when there is a choice: the person, one of their objects, an object to name, or a place. A
    player never sees the inventory of someone else's character: they write a name, and the GM can pick a real object.
  - When the target belongs to someone else, a whispered card asks the GM, and the owner of a player character, to confirm,
    choose an object or refuse. After a failed test, the GM refuses: the investiture is given back. With the
    *infusion.place* rule set to automatic, an action without a test is placed as soon as the player has chosen.
  - A closed window changes nothing: the buttons stay, even after a reload, and the investiture is held until the answer.
  - Once placed, the card says so, with an undo as long as no point is spent (not for an infusion on oneself, which has no
    points), and the GM can change the object.
  - An adversary's infusion on a player character is shown to the players without its author or points.
  - **Turn by turn** (Cosmere Enhanced System, rule *infusion.upkeep*): set to manual, a card at the start of the
    author's turn, for its owner and the GM, lists what they maintain, with **Stop** (on oneself), **Reinfuse…** (the
    Reinfuse action and its window) and **Spend**. A summary says what was spent and what ended, set to automatic too.
    An end outside spending is said in the chat. An upkeep that may be free (a spren bond) offers **Spend** or **Free
    this turn**. An adversary's cards are for the GM only. Outside an encounter, nothing is spent.
  - **Binding Strike and Binding Shot**: once the full damage of a melee attack (*Binding Strike*) or a ranged one
    (*Binding Shot*) is applied, its card offers **Infuse** on each target hit, to the attacker and the GM, and
    **Reinfuse** when the target already carries their Adhesion infusion, however it was made and at any distance. No
    action, no test: an Opportunity (declared) or 2 focus, plus the investiture, once per attack and target. The talent
    and the *Adhesion: Full Lashing* action are needed. A setting removes **Reinfuse** entirely. A graze offers nothing.
    An adversary's buttons and summary are for the GM only.
  - **Rigged Weaponry**: the same card for a melee attack, with the *Tension: Rigid Clothing* action and **Infuse** only.
  - **Tension Parry**: on the card of the latest attack, until its damage is applied, a button for each target the
    talent can protect (oneself, or an ally within reach), for its owner and the GM. It asks for the investiture,
    places the action that hardens a defense, spends the reaction (Advanced Encounters) and raises the Physical defense
    shown on the attack's card. The card cannot tell which defense is attacked: the player judges. Changing the card
    needs a GM online; without one, the new defense is only said by the card of *Tension Parry*.
  - **Regrowth** (Cosmere Enhanced System, rule *infusion.heal*): set to manual, a card at the start of the target's
    turn offers **Heal**, once per turn. Set to automatic, the system's own cards say the healing.
  - **Slippery ground** (Foundry 14, rule *infusion.zone*): each time a character enters the area made slick with
    Abrasion, a card for them and the GM has a button for the Agility test. The module then rolls the author's Abrasion
    without a dialog, even if the author is unconscious or dead, and compares the two: on a lower Agility the character
    falls Prone, by itself if the rule is set to automatic, with a button if it is manual; on a tie they stay up. The
    name and roll of an author that no player owns are for the GM only. *Adhesive Trap* gets no test: a single line
    says the character is caught (with a button placing the condition if the rule is manual). On Foundry 13 there are
    no areas, so no card.
  - **Illusions and animated objects** (*Illumination*, *Physical Illusion*, *Fine Control*, *Simple Illusion*): using the
    action opens the window of Cosmere Enhanced System, then the placement on the map. The card then shows the picture,
    name and number of tokens; if the placement of a token is given up, it says that the investiture is given back. A
    *Simple Illusion* whose picture was not placed keeps its investiture until **Undo**, or until it is placed from the sheet.
    **Attack**, on that card and at the start of the turn, makes the melee attack of a physical illusion (keen or impact, as
    you choose) or an animated object: the author rolls their surge, reach is measured from the token (the selected one,
    if there are several). At 0 health, with the rule *infusion.broken* set to manual, a card offers to end the infusion.
    An adversary's illusion leaves no trace in the players' chat: its cards and attacks are for the GM only, and a player who
    targets it reads ordinary defenses (those of the character it copies) where the GM reads 0.
  - **Specify…**, on the card of a placed Adhesion or Tension infusion, notes what is stuck or stiffened ("his boot").
    The text stays on the card and changes no rule.
- **Regain consciousness reminder** (on by default): when an Unconscious player character ends their turn, a card for its
  owner and the GM has a button that uses the *Regain Consciousness* action. One click removes the condition, whether
  the rules of Cosmere Enhanced System are manual or automatic.
- **Use a Skill and Gain Advantage** (on by default): using one of these actions opens the list of the character's skills,
  then the system's roll window. If the list is closed, the card keeps a **Choose a skill…** button, for its author and
  the GM. On the card of the test of *Gain Advantage*, the GM has a button for each target that grants the advantage (the
  module does not compare the test with the defense), or withdraws it. It is placed on the character's next test against
  that target with a different skill, which spends it, even if a disadvantage cancels it. An unused one ends with the
  encounter.
- **One injury per card**: the system's *Apply Injury* arrow would add one at each click.
- **Afflicted button on power cards** (on by default): when the text of the action used announces *Afflicted*, the card
  gets a button, for the GM and the owner of the caster, that places the condition with its amount and type.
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
- **Determined** (part of the *Conditions* setting, on by default): the card of a test rolled by a character with
  the condition has a button for the author of the roll and the GM. Use it when the test failed: it adds an opportunity
  to the card (with its +1 focus button) and removes the condition from the character, once. If the condition is already
  gone, nothing is added.
- **Raise the stakes** (on by default): the roll window of *Cheap Shot* and *Subtle Takedown* opens with *Raise the
  Stakes* checked; you can still uncheck it. It applies to the Handbook actions: the system's own ones open no roll
  window in 3.2.1. A roll made without the window (skip-dialog key) is not changed.
- **Off-hand Strike** (on by default): a *Strike* with the weapon held in the off hand costs 2 focus, 1 with its
  *Offhand* trait when active. The cost is added by default to the system's consumption window, with the reason; you
  can change the amount or uncheck it. Only the weapon's *Strike* and *Unarmed Attack* are concerned: if you use a
  *Strike* as a *Reactive Strike*, uncheck the cost.
  In an encounter, a character's *Unarmed Attack* takes a hand: the main hand, or the off hand once the main hand has
  struck this turn (2 focus, 1 with the expertise in unarmed attacks). A warning, never a block, says when a hand has
  already struck: an unarmed attack with both hands used, or a weapon after an unarmed attack with the same hand (a
  two-handed weapon uses both). *Reactive Strike* and talents that attack unarmed do not count, nor do adversaries. The
  hands are remembered by the client that attacks, until the next turn; reloading the page forgets them.
- **Roll window: chat roll mode** (on by default): the system's roll window has no roll mode field and always made the roll
  public. A roll validated through it (skill test, attack, action with a test) now takes the mode chosen under the chat
  (public, private GM, blind, self), or the explicit mode it was given. Rolls without the window (Alt-click) are unchanged.
- **Stance reactions** (on by default): when an attack card targets a character in a stance, a button reminds its owner
  and the GM of the reaction and launches it, never on its own. Ironstance: after a miss, *Reactive Strike* against the
  attacker. Vinestance: after a melee attack, an Athletics test against the attacker's Cognitive defense; on a success,
  the card offers the focus loss (pushing is done by hand, and the card says how far). The attack is compared with the Physical defense. With
  the Advanced Encounters fork (1.3.1.9 or later), only while an ordinary reaction is left, and the Vine test counts it.
  Without that API, the test is launched and the reaction is counted by hand.
- **Surprised weapons** (stow by default): when a combat starts, the weapons held in hand by a *Surprised* player character are stowed and a message says which (*Interact* draws them again); adversaries get a reminder only. Setting: stow / reminder only / nothing. A *Surprised* received later does not touch weapons.
- **Shardblade injury roll** (on by default, needs the Stormlight Handbook): a second button next to the injury roll, on the
  card of a character at 0 health, rolls the injury on the Handbook's Shardblade injury table, without the target's
  deflect. One roll per card, whichever button is used. Nothing from the Handbook's text is copied into the module. (The
  button of the actor sheet belongs to Cosmere Enhanced System.)
- **Heal with Medicine** (on by default):
  - Cosmere Enhanced System's **Treat (Medicine)** action (2 focus, a DC 15 Medicine test) gets a healing button on its
    card, which restores as much health as the healer's ranks in Medicine. To treat yourself, target your own token before
    using it: the test has a disadvantage.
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

- **Health at 0** (on by default): when a player character drops to 0 health (damage, sheet or token bar), a card
  seen by the owner and the GM offers **Unconscious**, which also sets Prone (the rule of Cosmere Enhanced System, already applied when it is automatic),
  and the **injury roll**, made once per
  card. Damage taken at 0 health brings the card back with the injury roll only. The card shows the conditions already
  set or ignored by immunity, and its buttons are disabled once health is above 0 again. Nothing applies without a
  click.
  Back above 0 (healing, undone damage, sheet), if Unconscious is still set, a small card with the same visibility
  offers **Remove Unconscious**, or says it was done when this rule is automatic. Prone stays.
  Every NPC gets the same card, seen by the GM only, as are the injury roll made from it and the card of its effect. It also offers **Defeated**,
  which marks the combatant and puts the *Dead* condition on the token as a small icon, like other conditions (the icon
  alone outside combat). Each unlinked token has its own card. The system's damage messages are unchanged.

Requires Foundry VTT 13 or later, the Cosmere RPG system 3.0.0 or later and Cosmere Enhanced System 1.21.0 or later. Tested on Foundry 13.351 and, with a ported
build of the system (3.2.0.1, the official system has no Foundry 14 release yet), on Foundry 14.371. Features that need
a premium book have not been tested on Foundry 14.

If [libWrapper](https://github.com/ruipin/fvtt-lib-wrapper) is installed and active,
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
  `opportunity` (a new opportunity threshold for the d20; the lowest wins), `complication` (a new complication threshold;
  the highest wins), `bonus` (added to the result), `penalty` (taken off the result, never below 0) and `message` (a translation key or a text; `{name}` is replaced). The sources are explained in the roll window and
  on the card.
- A **cost rule** receives the item, the actor, the consumption entries as the previous rules left them, and those
  rules' changes. It returns `{ consumption, reason, preset? }`: the new entries (the system's consumption models; do
  not modify the ones received, clone them), the text shown in the window, and optionally `{ index, amount }`, the
  amount to fill in for an entry the player can change. `addCostRule(id, rule, { last: true })` runs it after the others.
- `api.currentStance` was removed in 0.9.0: use `game.modules.get('cosmere-enhanced-system').api.stance(actor)`.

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

Foundry offers to install Cosmere Enhanced System with it. Then enable both in your world. Changes are listed in the [release notes](CHANGELOG.md).

## License

MIT.
