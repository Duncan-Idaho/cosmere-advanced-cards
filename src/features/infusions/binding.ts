/**
 * *Binding Strike*, *Binding Shot* (#176) et *Rigged Weaponry* (#169) : sur la carte d'une attaque dont les dégâts
 * complets ont été infligés, « Infuser » la cible ; pour l'Adhesion, « Réinfuser » son infusion, à toute distance. Le socle pose et garde les points ;
 * la carte fait payer une Opportunity (déclarée) ou 2 focus, et l'investiture d'une pose.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  ownerIds,
  postCard,
  type CardMessage,
} from '../../cards';
import { ces, type Infusion } from '../../ces';
import { MODULE_ID } from '../../constants';
import { carrierActor, carrierName, text, type InfusedActor } from './places';

/** Sur la carte d'attaque : les cibles qui ont reçu les dégâts complets. */
export const HIT_FLAG = 'bindingHit';
const FEATURE = 'infusions';

interface Talent {
  id: string;
  attack: 'melee' | 'ranged';
  surge: string;
  /** L'action du socle qui infuse. */
  action: string;
  /** Sur l'auteur, par carte : les cibles déjà servies. La carte peut être à un autre. */
  used: string;
  /** Réinfuser après une touche : l'humain ne l'a permis qu'à l'Adhesion (#176). */
  reinfuse: boolean;
}

const ADHESION = {
  surge: 'adh',
  action: 'ces-adhesion-full-lashing',
  used: 'bindingUsed',
  reinfuse: true,
};
const TALENTS: readonly Talent[] = [
  { id: 'binding-strike', attack: 'melee', ...ADHESION },
  { id: 'binding-shot', attack: 'ranged', ...ADHESION },
  {
    id: 'rigged-weaponry',
    attack: 'melee',
    surge: 'tsn',
    action: 'ces-tension-rigid-clothing',
    used: 'riggedUsed',
    reinfuse: false,
  },
];
const FOCUS_COST = 2;

interface OwnedItem {
  uuid: string;
  name: string;
  type: string;
  system: { id?: string; attack?: { type?: string } };
  parent?: { system?: { attack?: { type?: string } } } | null;
  actor?: BindingActor | null;
}

interface BindingActor extends InfusedActor {
  id: string;
  system: {
    resources: { inv?: { value: number; max: number }; foc: { value: number } };
  };
  items?: Iterable<OwnedItem>;
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  update(changes: object): Promise<unknown>;
}

interface AttackCard extends CardMessage {
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  canUserModify(user: unknown, action: 'update'): boolean;
}

interface Binding extends Pick<Talent, 'surge' | 'used' | 'reinfuse'> {
  author: BindingActor;
  talent: string;
  origin: string;
}

/** Les talents qu'ouvre l'attaque de cette carte : il faut aussi le pouvoir, donc l'action qui infuse. */
export function bindingsOf(message: Pick<CardMessage, 'getFlag'>): Binding[] {
  const uuid = message.getFlag('cosmere-rpg', 'message.item');
  if (typeof uuid !== 'string') return [];
  const item = (
    globalThis as unknown as { fromUuidSync(uuid: string, options: object): OwnedItem | null }
  ).fromUuidSync(uuid, { strict: false });
  const author = item?.actor;
  if (!item || !author) return [];
  // La frappe d'une arme est une action contenue dans l'arme, qui porte le type d'attaque.
  const type = item.parent?.system?.attack?.type ?? item.system.attack?.type;
  const items = [...(author.items ?? [])];
  return TALENTS.filter(({ attack }) => attack === type).flatMap(
    ({ id, action, surge, used, reinfuse }) => {
      const talent = items.find((one) => one.type === 'talent' && one.system.id === id);
      const origin = items.find((one) => one.type === 'action' && one.system.id === action);
      return talent && origin
        ? { author, talent: talent.name, origin: origin.uuid, surge, used, reinfuse }
        : [];
    },
  );
}

const hitsOf = (message: CardMessage) =>
  (message.getFlag(MODULE_ID, HIT_FLAG) as string[] | undefined) ?? [];

/** Les écritures l'une après l'autre : le système inflige les dégâts à toutes les cibles à la fois. */
let queue: Promise<unknown> = Promise.resolve();

/** Chez qui vient d'infliger les dégâts. */
export function noteHit(message: Pick<CardMessage, 'getFlag'>, target: string): Promise<unknown> {
  const card = message as AttackCard;
  const next = queue.then(async () => {
    const [binding] = bindingsOf(card);
    if (!binding || binding.author.uuid === target || hitsOf(card).includes(target)) return;
    if (!card.canUserModify(game.user, 'update')) return;
    await card.setFlag(MODULE_ID, HIT_FLAG, [...hitsOf(card), target]);
  });
  queue = next.catch(() => {});
  return next;
}

const usedOf = ({ author, used }: Binding, message: CardMessage) =>
  (author.getFlag(MODULE_ID, `${used}.${message.id}`) as string[] | undefined) ?? [];

/** Les infusions de l'auteur, de cette surge, sur cette cible ou dans ses objets, quelle qu'en soit la pose. */
const carried = ({ author, surge }: Binding, target: string): Infusion[] =>
  (ces().infusions.by(author as never) as Infusion[]).filter(
    (one) => one.surge === surge && !one.location && carrierActor(one)?.uuid === target,
  );

interface Answer {
  points: number;
  focus: boolean;
  /** Pose : ce qui est collé. Réinfusion : l'infusion choisie. */
  extra: string;
}

export function readAnswer(form: HTMLElement): Answer {
  const value = (name: string) =>
    form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value ?? '';
  const paid = form.querySelector<HTMLInputElement>('[name="cost"]:checked')?.value;
  return {
    points: Math.floor(Number(value('points'))),
    focus: paid === 'focus',
    extra: value('extra').trim(),
  };
}

export function group(label: string, ...controls: (Node | string)[]): HTMLElement {
  const element = document.createElement('div');
  element.className = 'form-group';
  const name = document.createElement('label');
  name.textContent = label;
  const fields = document.createElement('div');
  fields.className = 'form-fields';
  fields.append(...controls);
  element.append(name, fields);
  return element;
}

function contentOf(author: BindingActor, infusions: Infusion[] | null): string {
  const content = document.createElement('div');
  const points = document.createElement('input');
  points.type = 'number';
  points.name = 'points';
  points.setAttribute('min', '1');
  points.setAttribute('value', '1');
  points.setAttribute('max', String(author.system.resources.inv?.value ?? 0));
  content.append(group(text('binding.points'), points));

  const enough = author.system.resources.foc.value >= FOCUS_COST;
  const costs = ['opportunity', 'focus'].map((value) => {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'cost';
    radio.value = value;
    radio.toggleAttribute('checked', value === 'opportunity');
    radio.toggleAttribute('disabled', value === 'focus' && !enough);
    label.append(radio, ` ${text(`binding.${value}`)}`);
    return label;
  });
  content.append(group(text('binding.cost'), ...costs));

  if (!infusions) {
    const stuck = document.createElement('input');
    stuck.type = 'text';
    stuck.name = 'extra';
    content.append(group(text('binding.text'), stuck));
  } else if (infusions.length > 1) {
    const select = document.createElement('select');
    select.name = 'extra';
    for (const one of infusions) {
      const option = document.createElement('option');
      option.value = one.id;
      option.textContent = text('binding.one', {
        carrier: carrierName(one),
        points: String(one.points),
      });
      select.append(option);
    }
    content.append(group(text('binding.which'), select));
  }
  return content.innerHTML;
}

async function ask(title: string, ok: string, content: string): Promise<Answer | null> {
  const dialog = foundry.applications.api.DialogV2 as unknown as {
    wait(config: object): Promise<Answer | string | null | undefined>;
  };
  const answer = await dialog.wait({
    window: { title },
    classes: ['cac-binding-window'],
    position: { width: 420 },
    content,
    buttons: [
      {
        action: 'ok',
        label: ok,
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) => readAnswer(form),
      },
      { action: 'cancel', label: text('binding.cancel'), callback: () => 'cancel' },
    ],
    rejectClose: false,
  });
  return answer && typeof answer === 'object' ? answer : null;
}

const warn = (key: string) => void ui.notifications!.warn(text(key));

/** Rend vrai si rien n'a été fait : le bouton peut resservir. */
async function bind(
  message: CardMessage,
  binding: Binding,
  target: string,
  again: boolean,
): Promise<boolean> {
  const { author, talent, origin, surge } = binding;
  const name = actorFromUuid(target)?.name ?? '';
  const found = again ? carried(binding, target) : null;
  if (found && !found.length) return true;
  const answer = await ask(
    text('binding.title', { talent, target: name }),
    text(again ? 'binding.reinfuse' : 'binding.infuse'),
    contentOf(author, found),
  );
  if (!answer || !(answer.points >= 1)) return true;

  const { inv, foc } = author.system.resources;
  if (answer.points > (inv?.value ?? 0)) {
    warn('binding.noInvestiture');
    return true;
  }
  if (answer.focus && foc.value < FOCUS_COST) {
    warn('binding.noFocus');
    return true;
  }
  // Un autre client a pu servir cette cible pendant que la fenêtre était ouverte.
  const used = usedOf(binding, message);
  if (used.includes(target)) return false;
  const flag = `${binding.used}.${message.id}`;
  await author.setFlag(MODULE_ID, flag, [...used, target]);

  const id = found && (found.length > 1 ? answer.extra : found[0]!.id);
  const result = id
    ? await ces().infusions.reinfuse(id, answer.points)
    : await ces().infusions.infuse(author as never, {
        surge,
        points: answer.points,
        // Jamais dans un objet : l'effet n'y agirait pas sur la personne. Le texte ne vit que sur la carte.
        into: target,
        origin,
      });
  if (!result.ok) {
    await author.setFlag(MODULE_ID, flag, used);
    warn(result.refused === 'noGM' ? 'warnings.noGm' : 'warnings.failed');
    return true;
  }
  // `reinfuse` prend l'investiture ; `infuse` non.
  await author.update({
    ...(!id && { 'system.resources.inv.value': inv!.value - answer.points }),
    ...(answer.focus && { 'system.resources.foc.value': foc.value - FOCUS_COST }),
  });

  const infused = result.change.after;
  const carrier = infused ? carrierName(infused) : name;
  const lines = [
    text(id ? 'binding.reinfused' : 'binding.infused', {
      name: author.name,
      target: !id && answer.extra ? text('on', { item: carrier, name: answer.extra }) : carrier,
      points: String(answer.points),
    }),
    text(answer.focus ? 'binding.paidFocus' : 'binding.paidOpportunity', { talent }),
  ];
  // Ni l'auteur ni les points d'un adversaire ne se disent aux joueurs.
  const whisper = author.type === 'adversary' ? ownerIds(author) : [];
  await postCard(author, cardContent('cac-infusion-card', lines), whisper, {});
  return false;
}

export function drawBinding(message: CardMessage, html: HTMLElement, reinfuse: boolean): void {
  const hits = hitsOf(message);
  if (!hits.length || !message.isContentVisible) return;
  const body = html.querySelector('.chat-card');
  if (!body) return;
  const bindings = bindingsOf(message).filter(({ author }) => author.isOwner);
  for (const target of hits) {
    const actor = actorFromUuid(target);
    if (!actor) continue;
    for (const binding of bindings) {
      if (usedOf(binding, message).includes(target)) continue;
      const section = document.createElement('div');
      section.className = 'cac-binding';
      const line = document.createElement('p');
      line.textContent = text('binding.hit', { talent: binding.talent, target: actor.name });
      section.append(line);
      const button = (name: 'infuse' | 'reinfuse', icon: string) =>
        cardButton(
          FEATURE,
          message,
          { className: `cac-binding-${name}`, icon, label: text(`binding.${name}`) },
          true,
          () => bind(message, binding, target, name === 'reinfuse'),
        );
      section.append(button('infuse', 'fa-hand-sparkles'));
      if (reinfuse && binding.reinfuse && carried(binding, target).length) {
        section.append(button('reinfuse', 'fa-arrows-rotate'));
      }
      body.insertBefore(section, body.querySelector(':scope > .chat-card-tray'));
    }
  }
}
