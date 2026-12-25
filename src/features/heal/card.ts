/** Le bouton de soin des cartes de « Soigner » et de *Field Medicine*. */
import { ces } from '../../ces';
import { MODULE_ID } from '../../constants';
import { applyTargets } from '../../apply-targets';
import { recoveryFormula, succeeds, type HealKind } from './rules';
import {
  healKind,
  medicineRank,
  SYSTEM_ID,
  type Resuscitation,
  type SystemActor,
  type SystemItem,
} from './system';

export interface HealMessage {
  id: string | null;
  isAuthor: boolean;
  actorSource: SystemActor | null;
  itemSource: SystemItem | null;
  rolls: readonly {
    total?: number;
    options: { cacSelf?: boolean; cacResuscitation?: Resuscitation; damageType?: string };
  }[];
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
}

interface Heal {
  kind: HealKind;
  success: boolean;
  /** *Resuscitation* : le test visait une cible *Unconscious* ou *Dead*. */
  resuscitation: boolean;
  /** Une de ces cibles était morte : le délai depuis la mort est à vérifier. */
  dead: boolean;
  /** Le test avait le désavantage de qui se soigne. */
  self: boolean;
  healer: SystemActor;
  item: SystemItem;
}

const key = (name: string) => `${MODULE_ID}.heal.${name}`;
const warn = (name: string, data: Record<string, string> = {}) =>
  void ui.notifications!.warn(game.i18n!.format(key(`warnings.${name}`), data));

const setting = (name: string) =>
  (game.settings as unknown as { get(scope: string, name: string): unknown }).get(SYSTEM_ID, name);

/** Le soin qu'offre une carte, ou `null`. */
function healOf(message: HealMessage): Heal | null {
  const item = message.itemSource;
  const kind = healKind(item);
  const healer = message.actorSource;
  const roll = message.rolls[0];
  if (!item || !kind || !healer || !roll || roll.total === undefined) return null;
  // Une action qui porterait sa formule de soin a déjà les boutons du système.
  if (message.rolls.some((r) => r.options.damageType !== undefined)) return null;
  const dc = roll.options.cacResuscitation?.dc;
  return {
    kind,
    success: succeeds(roll.total, dc),
    resuscitation: dc !== undefined,
    dead: !!roll.options.cacResuscitation?.dead,
    self: !!roll.options.cacSelf,
    healer,
    item,
  };
}

/**
 * La santé que *Field Medicine* rend à une cible : un jet lancé une fois par carte, un second clic reprend le même
 * résultat. Un adversaire n'a pas de dé de récupération : il ne regagne que les rangs, sur une réussite.
 */
async function fieldAmount(message: HealMessage, heal: Heal, actor: SystemActor): Promise<number> {
  const rank = medicineRank(heal.healer);
  const die = actor.system.recovery?.die.value;
  if (!die) {
    warn('noRecoveryDie', { name: actor.name });
    return heal.success ? rank : 0;
  }
  const flag = `fieldHeal.${actor.uuid.replaceAll('.', '-')}`;
  const stored = message.getFlag(MODULE_ID, flag);
  if (typeof stored === 'number') return stored;

  const roll = await new Roll(recoveryFormula(die, { success: heal.success, rank })).evaluate();
  await roll.toMessage({
    speaker: ChatMessage.getSpeaker({ actor: actor as unknown as Actor }),
    flavor: game.i18n!.format(key('recovery'), { name: actor.name }),
  });
  if (message.isAuthor || game.user!.isGM) await message.setFlag(MODULE_ID, flag, roll.total);
  return roll.total!;
}

async function heal(message: HealMessage, heal: Heal, actor: SystemActor): Promise<void> {
  if (actor.uuid === heal.healer.uuid && !heal.self) return warn('selfWithoutDisadvantage');
  if (actor.statuses.has('unconscious') && !heal.resuscitation)
    return warn('unconscious', { name: actor.name });
  if (!actor.isOwner) return warn('notOwner', { name: actor.name });

  // « Soigner » raté soigne comme une réussite : le MJ passe outre le test.
  // *Resuscitation* manquée : la cible ne regagne rien, pas même son dé de récupération.
  const amount =
    heal.kind !== 'field'
      ? medicineRank(heal.healer)
      : heal.resuscitation && !heal.success
        ? 0
        : await fieldAmount(message, heal, actor);
  // *Resuscitation* réussie : un mort revient à la vie, avant de regagner sa santé.
  if (heal.resuscitation && heal.success && actor.statuses.has('dead')) {
    const data = { item: heal.item.uuid };
    await ces().rules.run({ rule: 'life.return', actor: actor.uuid, data });
    // Pas ramené (règle refusée, ou aucun MJ pour un personnage d'un autre) : il ne regagne rien.
    if (ces().states.has(actor, 'dead')) return warn('noGm', { name: actor.name });
  }
  if (amount > 0) {
    await actor.applyDamage([{ amount, type: 'heal' }], { originatingItem: heal.item });
  }
}

async function onClick(message: HealMessage, offer: Heal): Promise<void> {
  const tokens = applyTargets(setting('applyButtonsTo'), canvas?.tokens?.controlled ?? [], [
    ...game.user!.targets,
  ]);
  if (!tokens.length) return warn('noTarget');
  for (const token of tokens) {
    const actor = token.actor as unknown as SystemActor | null;
    if (actor) await heal(message, offer, actor);
  }
}

function label({ kind, success, healer, resuscitation }: Heal): string {
  const rank = String(medicineRank(healer));
  if (resuscitation) {
    return game.i18n!.format(
      key(success ? 'button.resuscitationSuccess' : 'button.resuscitationFailure'),
      {
        rank,
      },
    );
  }
  if (kind === 'treat') {
    return game.i18n!.format(key(success ? 'button.treat' : 'button.treatFailure'), { rank });
  }
  return success
    ? game.i18n!.format(key('button.fieldSuccess'), { rank })
    : game.i18n!.localize(key('button.fieldFailure'));
}

/** Ajoute le bouton à la carte, avant la section des cibles, si le réglage du système permet les boutons. */
export function addHealButton(message: HealMessage, html: HTMLElement): void {
  const card = html.querySelector('.chat-card');
  const offer = card && setting('enableApplyButtons') ? healOf(message) : null;
  if (!card || !offer) return;

  const button = document.createElement('button');
  button.type = 'button';
  // Grisé sur « Soigner » raté, mais pas désactivé.
  button.className = 'cac-heal';
  if ((offer.kind === 'treat' || offer.resuscitation) && !offer.success)
    button.classList.add('cac-failed');
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-heart';
  button.append(icon, ` ${label(offer)}`);
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Même veto que les boutons du système (`rpg:src/system/documents/chat-message.ts:1162-1169`).
    const hooks = Hooks as unknown as { call(name: string, ...args: unknown[]): boolean };
    if (hooks.call(`${SYSTEM_ID}.chatMessageInteract`, message, event) === false) return;
    void onClick(message, offer);
  });
  const tray = card.querySelector(':scope > .chat-card-tray');
  card.insertBefore(button, tray);
  if (!offer.dead) return;
  // Le moment de la mort n'est pas suivi : la règle du délai est rappelée, au MJ et au joueur de la vérifier.
  const delay = document.createElement('p');
  delay.className = 'cac-heal-delay';
  delay.textContent = game.i18n!.format(key('resuscitation.delay'), {
    rank: String(medicineRank(offer.healer)),
  });
  card.insertBefore(delay, tray);
}
