# Cosmere Advanced Cards

Enhancements for the roll and action chat cards of the [Cosmere RPG](https://github.com/the-metalworks/cosmere-rpg)
system for Foundry VTT. Each enhancement can be turned on or off in the module settings.

> [!WARNING]
> **AI notice:** this module is written by an AI (Claude), under human direction.

## Features

- **Open the targets section of roll cards automatically**, for the GM only (default), for everyone, or for nobody (the
  system's behaviour), chosen by the GM in the module settings. A click still closes the section.
- **Heal with Medicine** (on by default):
  - an action, **Treat (Medicine)**, in the module compendium: 2 focus, a DC 15 Medicine test, and a healing button on
    the card that restores as much health as the healer's ranks in Medicine. Without a rank in Medicine, the actor sheet
    does not offer it. It is added along with the system's *Basic
    Actions Pack*; characters that already have their actions get it by dragging it from the compendium. To treat
    yourself, target your own token before using it: the test has a disadvantage.
  - the same button for the **Field Medicine** talent: the target's recovery die, plus the ranks in Medicine on a
    success.

  Like the system's own buttons, the healing button applies to the tokens chosen by the system setting (by default the
  selected ones): the player who clicks must own the character healed, otherwise the GM clicks.

Requires Foundry VTT 13 and the Cosmere RPG system 3.0.0 or later.

## Installation

In Foundry, open *Add-on Modules* → *Install Module* and paste the manifest URL:

```
https://github.com/Duncan-Idaho/cosmere-advanced-cards/releases/latest/download/module.json
```

Then enable the module in your world. Changes are listed in the [release notes](CHANGELOG.md).

## License

MIT.
