# Cosmere Advanced Cards

Enhancements for the roll and action chat cards of the [Cosmere RPG](https://github.com/the-metalworks/cosmere-rpg)
system for Foundry VTT. Each enhancement can be turned on or off in the module settings.

> [!WARNING]
> **AI notice:** this module is written by an AI (Claude), under human direction.

## Features

- **Open the targets section of roll cards automatically**, for the GM only (default), for everyone, or for nobody (the
  system's behaviour), chosen by the GM in the module settings. A click still closes the section.
- **Split the recovery die between health and focus**, after *Recover* or a short rest: a panel under the roll applies
  the split to the character, up to their maximums. It replaces the apply buttons of the *Recover* card, so the
  character is not healed twice. On by default. The panel is shown to the owner of the character who rolled, and to the
  GM.
- **Focus buttons on cards**, enabled by default: +1 when a roll has an opportunity, -1 when it has a complication, and
  -1, -2 or -4 when the card has targets (resisting influence). A plot die rolled on its own counts. Nothing is applied
  without a click. Like the system's apply buttons, they act on the tokens chosen by the *Apply Buttons* setting
  (selected tokens by default), and holding the system's *skip dialog* key (Alt) while clicking asks for a modifier.

Requires Foundry VTT 13 and the Cosmere RPG system 3.0.0 or later.

## Installation

In Foundry, open *Add-on Modules* → *Install Module* and paste the manifest URL:

```
https://github.com/Duncan-Idaho/cosmere-advanced-cards/releases/latest/download/module.json
```

Then enable the module in your world. Changes are listed in the [release notes](CHANGELOG.md).

## License

MIT.
