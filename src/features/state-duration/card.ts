/**
 * Le bouton de durée de la carte d'un pouvoir qui pose un état : il demande quand l'état finit, puis le pose ou le
 * refait avec cette fin. Le socle compte et retire.
 */
import { aimedTargets, targetedDefense, type AttackMessage } from '../../attack-cards';
import {
  actorFromUuid,
  cardButton,
  combatantOf,
  hasActiveGM,
  statusLabel,
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, type EffectTemplate, type RuleRequest } from '../../ces';
import { MODULE_ID } from '../../constants';
import { askEnd } from './dialog';
import { endOptions, endsFor, suggestedEnd, timedTemplates, type Seats } from './ends';

const SYSTEM_ID = 'cosmere-rpg';

type Caster = CardActor & { items: { get(id: string): Item | undefined } };

interface Item {
  uuid: string;
  name: string;
  system: { description?: { value?: string } };
}

export interface PowerMessage extends CardMessage, AttackMessage {
  actorSource: Caster | null;
  itemSource: Item | null;
}

interface Power {
  caster: Caster;
  item: Item;
}

const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.stateDuration.${key}`, data);
const warn = (key: string, data: Record<string, string> = {}) =>
  void ui.notifications!.warn(text(`warnings.${key}`, data));

function seatsFor(caster: Caster, targets: CardActor[]): { seats: Seats; combat: boolean } {
  const own = combatantOf(caster.uuid);
  const seated = targets.map(({ uuid }) => combatantOf(uuid));
  const combat = own?.combat ?? seated.find(Boolean)?.combat;
  return {
    combat: !!combat,
    seats: {
      running: (combat && ces().turns.current(combat)?.combatant) || null,
      caster: own?.combatant ?? null,
      targets: seated.map((seat) => seat?.combatant ?? null),
    },
  };
}

/**
 * Ce que la règle `action.use` poserait l'est déjà par ce pouvoir, avec la fin choisie par le bouton : la jouer poserait
 * en plus l'état sans fin. Sans retrait à faire, et avec des états posés seulement.
 */
export function alreadyPlaced({ actor, data }: RuleRequest): boolean {
  const { item: uuid, targets } = data;
  if (typeof uuid !== 'string') return false;
  const item = (
    globalThis as unknown as { fromUuidSync(uuid: string): object | null }
  ).fromUuidSync(uuid);
  const rule = item && ces().catalog.find(item as never);
  if (!rule?.applies?.length || rule.removes?.length) return false;
  return rule.applies.every(({ status, target }) => {
    const recipients = target === 'self' ? [actor] : Array.isArray(targets) ? targets : [];
    return (
      !!status &&
      recipients.some((recipient) => {
        const found = actorFromUuid(recipient as string);
        return ces()
          .states.get(found!, status)
          ?.instances.some(
            ({ origin, duration }) =>
              origin?.uuid === uuid && (duration.value !== null || duration.expiry !== null),
          );
      })
    );
  });
}

/** Poser refait l'état : ce que le même pouvoir avait posé avant garderait l'état au-delà de la fin choisie. */
async function replace(
  target: CardActor,
  { status, value }: EffectTemplate,
  origin: string,
  posed: string | undefined,
  reason: { rule: string; label: string },
): Promise<void> {
  const same = (other: unknown) => JSON.stringify(other ?? null) === JSON.stringify(value ?? null);
  for (const instance of ces().states.get(target, status!).instances) {
    if (instance.effect === posed || !instance.removable) continue;
    if (instance.origin?.uuid !== origin || !same(instance.value)) continue;
    await ces().states.remove(target, instance.effect, { reason });
  }
}

async function onClick(
  message: PowerMessage,
  { caster, item }: Power,
  template: EffectTemplate,
): Promise<void> {
  const status = template.status!;
  const self = template.target === 'self';
  const defense = targetedDefense(item.system.description?.value ?? '');
  const aimed = self ? [caster] : aimedTargets<CardActor>(message, defense, template.on === 'hit');
  if (typeof aimed === 'string') return warn(aimed);
  // Sans MJ, seulement les personnages de qui clique.
  const targets = aimed.filter((target) => hasActiveGM() || target.isOwner);
  if (targets.length < aimed.length) warn('noGm');
  if (!targets.length) return;

  const { seats, combat } = seatsFor(caster, targets);
  const offered = endsFor(seats, combat, self);
  const title = `${statusLabel(status)} : ${targets.map(({ name }) => name).join(', ')}`;
  const end = await askEnd(title, offered, suggestedEnd(template, offered));
  if (!end) return;

  const reason = { rule: MODULE_ID, label: item.name, item: item.uuid, message: message.id };
  const placed: string[] = [];
  for (const [index, target] of targets.entries()) {
    const result = await ces().states.apply(target, status, {
      ...(template.value !== undefined && { value: template.value }),
      origin: item.uuid,
      reason,
      ...endOptions(end, seats, index),
    });
    if (!result.ok) {
      warn(result.refused === 'immune' || result.refused === 'noGM' ? result.refused : 'refused', {
        name: target.name,
      });
      continue;
    }
    await replace(target, template, item.uuid, result.change.after?.effect, reason);
    placed.push(target.name);
  }
  if (!placed.length) return;
  ui.notifications!.info(
    text('placed', {
      status: statusLabel(status),
      targets: placed.join(', '),
      end: text(`end.${end}`),
    }),
  );
}

/** Pour le MJ et le propriétaire du lanceur, avant la section des cibles. */
export function addDurationButtons(
  setting: string,
  message: PowerMessage,
  html: HTMLElement,
): void {
  const caster = message.actorSource;
  const id = message.getFlag(SYSTEM_ID, 'message.item');
  if (!message.isContentVisible || !caster?.isOwner || typeof id !== 'string') return;
  // Une description envoyée au chat ne porte que l'identifiant de l'objet.
  const item = message.itemSource ?? caster.items.get(id);
  const templates = item ? timedTemplates(ces().catalog.find(item as never)?.applies ?? []) : [];
  const section = html.querySelector('.chat-card');
  if (!item || !templates.length || !section) return;

  const bar = document.createElement('div');
  bar.className = 'cac-durations';
  for (const template of templates) {
    bar.append(
      cardButton(
        setting,
        message,
        {
          className: 'cac-duration',
          icon: 'fa-hourglass-half',
          label: text('button', { status: statusLabel(template.status!) }),
        },
        true,
        async () => {
          await onClick(message, { caster, item }, template);
          return true;
        },
      ),
    );
  }
  section.insertBefore(bar, section.querySelector('.chat-card-section.targets'));
}
