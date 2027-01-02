/**
 * La carte d'une infusion (#166). La carte de l'action porte la demande du socle (règle `infusion.place`) ; une seconde
 * carte, chuchotée, demande l'accord de qui possède la cible. Le socle garde la trace de la demande sur l'auteur : tant
 * qu'elle y est, les boutons servent, même après un rechargement.
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  gmIds,
  hasActiveGM,
  isHidden,
  ownerIds,
  postCard,
  type CardMessage,
} from '../../cards';
import {
  ces,
  type Infusion,
  type InfusionChange,
  type InfusionInto,
  type InfusionRule,
  type RuleEvent,
  type RuleRequest,
} from '../../ces';
import { MODULE_ID } from '../../constants';
import { askPlace } from './ask';
import { group } from './binding';
import { attack, canAttack, image, isFigure, lookOf, namesOf } from './figure';
import {
  carrierActor,
  carrierName,
  hostOf,
  isSecret,
  kindOf,
  nameOf,
  text,
  type Choice,
  type InfusedActor,
  type Place,
} from './places';

export const FLAG = 'infusion';
const RULE = 'infusion.place';
const FEATURE = 'infusions';

/** Ce que garde le message. */
interface InfusionCard {
  /** `cancelled` : l'auteur a renoncé à placer le jeton, le socle a tout rendu. */
  phase: 'due' | 'done' | 'refused' | 'cancelled';
  request: RuleRequest;
  /**
   * Le choix fait dans la fenêtre, en JSON : Foundry fusionne un objet mis à jour avec l'ancien, et un lieu s'ajouterait à
   * un objet.
   */
  choice?: string;
  /** L'auteur a choisi : il ne manque que l'accord de qui possède la cible. */
  asked?: boolean;
  /** La seconde carte, celle de l'accord. */
  confirm?: boolean;
  /** Une fois posée. */
  id?: string;
  points?: number | null;
  target?: string;
  /** Ce qui est collé ou raidi, si l'auteur l'a précisé : pour la table seulement. */
  detail?: string;
}

/** Ce que porte la demande du socle (son `docs/api.md`, § 11). */
interface PlaceData {
  request: string;
  item: string;
  points: number;
  into?: Place;
  more?: Place[];
  targets?: string[];
  test?: boolean;
}

interface StoredMessage extends CardMessage {
  author?: object | null;
  update(changes: object): Promise<unknown>;
  canUserModify(user: unknown, action: 'update'): boolean;
}

interface ActionItem {
  uuid: string;
  name: string;
  system: { activation?: { type?: string } };
}

const isGM = () => game.user!.isGM;
const isActiveGM = () =>
  !!(game as unknown as { users: { activeGM?: { isSelf?: boolean } | null } }).users.activeGM
    ?.isSelf;

const messages = () =>
  (game as unknown as { messages: { contents: StoredMessage[] } }).messages.contents;

const cardOf = (message: CardMessage) =>
  message.getFlag(MODULE_ID, FLAG) as InfusionCard | undefined;

const dataOf = ({ data }: RuleRequest) => data as unknown as PlaceData;
const authorOf = ({ actor }: RuleRequest) => actorFromUuid<InfusedActor>(actor);

const itemOf = (uuid: string) =>
  (
    globalThis as unknown as {
      fromUuidSync(uuid: string, options: object): ActionItem | null;
    }
  ).fromUuidSync(uuid, { strict: false });

const infusesOf = (item: ActionItem | null): InfusionRule | null =>
  (item && ces().catalog.find(item as never)?.infuses) ?? null;

const chosen = ({ choice }: InfusionCard) =>
  choice === undefined ? null : (JSON.parse(choice) as Choice);

const intoOf = (card: InfusionCard): Place | undefined =>
  chosen(card)?.into ?? dataOf(card.request).into;

/** La demande, complétée par le choix. */
const requestWith = (request: RuleRequest, choice: Choice | null): RuleRequest =>
  choice ? { ...request, data: { ...request.data, ...choice } } : request;

const traceOf = (request: RuleRequest, author: InfusedActor) =>
  ces().infusions.pending(author as never)[dataOf(request).request];

/** Comme le socle en juge : le MJ, ou qui possède le personnage à écrire. */
const canAccept = (into: Place | undefined, author: InfusedActor) =>
  isGM() || (into !== undefined && !!hostOf(into, author)?.isOwner);

/** Y a-t-il autre chose à choisir que la cible visée ? */
const hasChoice = ({ data }: RuleRequest, rule: InfusionRule | null) =>
  !!rule &&
  // Ce que l'on place sur la carte se choisit dans la fenêtre du socle.
  !rule.token &&
  !rule.tile &&
  (data.into === undefined || rule.into.includes('item') || rule.into.includes('location'));

const warn = (key: string) => void ui.notifications!.warn(text(`warnings.${key}`));

// Écrire les cartes

const cardsFor = (request: RuleRequest) =>
  messages().filter((message) => {
    const card = cardOf(message);
    return card && dataOf(card.request).request === dataOf(request).request;
  });

const canModify = (message: StoredMessage) => message.canUserModify(game.user, 'update');

/** Change les cartes de cette demande que ce client peut changer ; rend leur nombre. */
async function updateCards(request: RuleRequest, changes: Partial<InfusionCard>): Promise<number> {
  const cards = cardsFor(request).filter(canModify);
  for (const card of cards) await card.update({ flags: { [MODULE_ID]: { [FLAG]: changes } } });
  return cards.length;
}

const RECENT = 30;

/** La carte de l'usage : le système y note l'objet (`rpg:src/system/documents/item.ts:1448`, 3.2.1). */
const usageCard = ({ data }: RuleRequest) =>
  messages()
    .slice(-RECENT)
    .reverse()
    .find(
      (message) => message.getFlag('cosmere-rpg', 'message.item') === data.item && !cardOf(message),
    );

const post = (author: InfusedActor, card: InfusionCard, whisper: string[]) =>
  postCard(author, cardContent('cac-infusion-card', []), whisper, { [FLAG]: card });

/** Sur la carte de l'action ; à défaut (absente, ou écrite par un autre), sur une carte à elle. */
async function attach(card: InfusionCard, author: InfusedActor): Promise<void> {
  const usage = usageCard(card.request);
  if (usage && canModify(usage)) {
    await usage.update({ flags: { [MODULE_ID]: { [FLAG]: card } } });
    return;
  }
  const open = card.phase === 'done' && !isSecret(author);
  await post(author, card, open ? [] : ownerIds(author));
}

/** Le MJ, et les propriétaires d'un personnage joueur ; un adversaire ne se montre pas à eux. */
const judges = (into: Place, author: InfusedActor) => {
  const host = hostOf(into, author);
  return host && !isSecret(author) ? ownerIds(host) : gmIds();
};

/** En auto et sans test, le MJ actif accepte de lui-même : voir `acceptAlone`. */
const isAlone = (item: string) =>
  ces().rules.mode(RULE) === 'auto' && itemOf(item)?.system.activation?.type !== 'skill_test';

/** Demande l'accord de qui possède la cible. */
async function propose(
  request: RuleRequest,
  author: InfusedActor,
  choice: Choice | null,
): Promise<void> {
  const asked = { asked: true, ...(choice && { choice: JSON.stringify(choice) }) };
  const updated = await updateCards(request, asked);
  if (updated && hasActiveGM() && isAlone(dataOf(request).item)) return;
  const whisper = judges(requestWith(request, choice).data.into as Place, author);
  const confirm = cardsFor(request).find((message) => cardOf(message)!.confirm);
  if (confirm && canModify(confirm)) return void (await confirm.update({ whisper }));
  await post(author, { phase: 'due', request, ...asked, confirm: true }, whisper);
}

/** Rend vrai si rien n'a été posé : le bouton peut resservir. */
async function run(request: RuleRequest): Promise<boolean> {
  if (await ces().rules.run(request)) return false;
  warn(hasActiveGM() ? 'failed' : 'noGm');
  return true;
}

// Ce que le socle annonce

/** La dernière infusion posée par cette action, chez le client qui la pose : l'annonce de la règle ne la dit pas. */
const placed = new Map<string, string>();
const placedKey = (author: string, item: unknown) => `${author} ${String(item)}`;

/** Les demandes dont la pose vient d'être faite ici, le temps que leur carte le dise. */
const finished = new Set<string>();

/** Chez un seul client : celui de l'usage (`due`), ou celui qui joue la règle (`done`). */
export async function onPlace({ rule, phase, request }: RuleEvent): Promise<void> {
  const author = rule === RULE ? authorOf(request) : null;
  if (!author) return;
  if (phase === 'done') return onPlaced(request, author);
  const { test, into, item } = dataOf(request);
  await attach({ phase, request }, author);
  // Rien à juger ni à choisir : l'accord se demande tout de suite.
  if (!test && into !== undefined && !hasChoice(request, infusesOf(itemOf(item)))) {
    await propose(request, author, null);
  }
}

async function onPlaced(request: RuleRequest, author: InfusedActor): Promise<void> {
  finished.add(dataOf(request).request);
  const id = placed.get(placedKey(author.uuid, dataOf(request).item));
  const infusion = id === undefined ? null : ces().infusions.get(id);
  const done = {
    phase: 'done',
    ...(infusion && {
      id: infusion.id,
      points: infusion.points,
      target: carriersName(infusion, author),
    }),
  } as const;
  if (!(await updateCards(request, done))) await attach({ request, ...done }, author);
  if (infusion && isSecret(author)) {
    await tellPlayers(infusion, author, itemOf(dataOf(request).item)?.name ?? '');
  }
}

/** L'infusion d'un adversaire sur des personnages joueurs : l'effet, sans son auteur ni ses points. */
async function tellPlayers(
  infusion: Infusion,
  author: InfusedActor,
  effect: string,
): Promise<void> {
  const others = ces()
    .infusions.by(author as never)
    .filter(({ parent }) => parent === infusion.id);
  for (const one of [infusion, ...others]) {
    const host = one.target === 'location' ? null : carrierActor(one);
    if (!host || host.type === 'adversary' || host.uuid === author.uuid) continue;
    const line = text('seen', { target: carrierName(one), effect });
    const whisper = isHidden(host.uuid) ? ownerIds(host) : [];
    await postCard(host, cardContent('cac-infusion-seen', [line]), whisper, {});
  }
}

/** Placement abandonné : le socle a tout rendu avant de rien demander, donc sans carte. Celle de l'action le dit. */
async function onCancelled(uuid: string): Promise<void> {
  const item = itemOf(uuid) as (ActionItem & { actor?: InfusedActor | null }) | null;
  const author = item?.actor;
  if (!author || !infusesOf(item)?.token) return;
  // L'annonce ne nomme pas la demande : une carte en attente sans trace est celle qui vient d'être refusée.
  const refused = messages().some((message) => {
    const card = cardOf(message);
    return (
      card?.phase === 'due' && card.request.data.item === uuid && !traceOf(card.request, author)
    );
  });
  const usage = messages()
    .slice(-RECENT)
    .reverse()
    .find((message) => message.getFlag('cosmere-rpg', 'message.item') === uuid);
  if (refused || !usage || cardOf(usage) || !canModify(usage)) return;
  const request: RuleRequest = { rule: RULE, actor: author.uuid, data: { item: uuid } };
  const card: InfusionCard = { phase: 'cancelled', request };
  await usage.update({ flags: { [MODULE_ID]: { [FLAG]: card } } });
}

/** Chez tous les clients. Une pose refusée, ou ratée, se dit sur ses cartes : par le MJ actif, sinon par qui l'a refusée. */
export async function onInfusionChange({
  change,
  after,
  reason,
  user,
}: InfusionChange): Promise<void> {
  if (reason.rule !== RULE) return;
  if (change === 'infused' && after && !after.parent) {
    placed.set(placedKey(after.author, reason.item), after.id);
  }
  if (change === 'refused' && user === game.user!.id) await onCancelled(String(reason.item));
  if (change !== 'refused' || !(hasActiveGM() ? isActiveGM() : user === game.user!.id)) return;
  for (const message of messages()) {
    const card = cardOf(message);
    if (card?.phase !== 'due' || card.request.data.item !== reason.item) continue;
    const author = authorOf(card.request);
    if (!author || traceOf(card.request, author) || finished.has(dataOf(card.request).request)) {
      continue;
    }
    if (canModify(message)) {
      await message.update({ flags: { [MODULE_ID]: { [FLAG]: { phase: 'refused' } } } });
    }
  }
}

/**
 * Règle en auto, sans test : chez le MJ actif, le choix du joueur est posé sans clic, comme le socle le fait d'une cible
 * visée. Tout est relu ici : l'auteur du message doit posséder celui de l'infusion, et l'action permettre ce choix.
 */
export async function acceptAlone(message: StoredMessage): Promise<void> {
  const card = cardOf(message);
  if (!isActiveGM() || card?.phase !== 'due' || !card.asked) return;
  const author = authorOf(card.request);
  const into = intoOf(card);
  const trace = author && traceOf(card.request, author);
  if (!trace || into === undefined || !isAlone(trace.item)) return;
  if (!message.author || !author.testUserPermission(message.author, 'OWNER')) return;
  if (!infusesOf(itemOf(trace.item))?.into.includes(kindOf(into, author))) return;
  await ces().rules.run(requestWith(card.request, chosen(card)));
}

// Dessiner

interface Shape {
  name: string;
  icon: string;
  enabled?: boolean;
  onClick: () => Promise<boolean | void>;
}

const room = ({ system }: InfusedActor) => {
  const { value = 0, max } = system?.resources?.inv ?? {};
  return ((typeof max === 'object' ? max.value : max) ?? Infinity) - value;
};

interface Drawing {
  lines: string[];
  /** Ce que l'on voit sur la carte, devant la première ligne. */
  img?: string;
  buttons: Shape[];
}

function drawDue(card: InfusionCard, author: InfusedActor): Drawing | null {
  const { request, asked } = card;
  const { item: uuid, targets = [] } = dataOf(request);
  const into = intoOf(card);
  const accept = canAccept(into, author);
  if (!author.isOwner && !(asked && accept)) return null;
  const trace = traceOf(request, author);
  if (!trace) return { lines: [text('settled')], buttons: [] };

  const item = itemOf(uuid);
  const rule = infusesOf(item);
  const points = String(trace.points);
  const choose = () =>
    askPlace({
      author,
      rule: rule!,
      targets,
      item: item!.name,
      points: trace.points,
      into,
    });
  const settle = async (choice: Choice | null) => {
    const next = requestWith(request, choice);
    if (canAccept(next.data.into as Place, author)) return run(next);
    await propose(request, author, choice);
    return true;
  };
  const pick = async () => {
    const choice = await choose();
    return choice ? settle(choice) : true;
  };
  const open = hasChoice(request, rule);
  const refuse: Shape = {
    name: 'refuse',
    icon: 'fa-xmark',
    onClick: async () => {
      const { ok } = await ces().infusions.refuse(requestWith(request, chosen(card)));
      if (!ok) warn(hasActiveGM() ? 'failed' : 'noGm');
      return !ok;
    },
  };

  if (!asked) {
    return {
      lines: [text('pending', { points })],
      buttons: [
        {
          name: 'infuse',
          icon: 'fa-hand-sparkles',
          enabled: !!rule,
          onClick: open ? pick : () => settle(null),
        },
        ...(accept ? [refuse] : []),
      ],
    };
  }
  const more = rule?.token ? (dataOf(request).more ?? []) : [];
  const target = namesOf([into!, ...more].map((one) => nameOf(one, author)));
  const line = text('asked', { name: author.name, target, points });
  if (accept) {
    return {
      lines: [line],
      buttons: [
        { name: 'confirm', icon: 'fa-check', onClick: () => settle(chosen(card)) },
        refuse,
        ...(open ? [{ name: 'choose', icon: 'fa-list', onClick: pick }] : []),
      ],
    };
  }
  return {
    lines: [line, text('waiting')],
    buttons: open ? [{ name: 'change', icon: 'fa-pen', onClick: pick }] : [],
  };
}

/** Coller ou raidir : le livre vise un objet porté, l'infusion est sur la personne pour que son état agisse. */
const DETAILED = ['adh', 'tsn'];

/** `null` : fenêtre fermée. Un texte vide efface la précision. */
async function askDetail(detail: string): Promise<string | null> {
  const input = document.createElement('input');
  input.type = 'text';
  input.name = 'detail';
  input.setAttribute('value', detail);
  const content = document.createElement('div');
  content.append(group(text('detail.label'), input));
  const dialog = foundry.applications.api.DialogV2 as unknown as {
    wait(config: object): Promise<{ detail: string } | string | null | undefined>;
  };
  const answer = await dialog.wait({
    window: { title: text('detail.title') },
    classes: ['cac-detail-window'],
    position: { width: 420 },
    content: content.innerHTML,
    buttons: [
      {
        action: 'ok',
        label: text('detail.ok'),
        default: true,
        callback: (_: Event, { form }: { form: HTMLFormElement }) => ({
          detail: form.querySelector<HTMLInputElement>('[name="detail"]')!.value.trim(),
        }),
      },
      { action: 'cancel', label: text('ask.cancel'), callback: () => 'cancel' },
    ],
    rejectClose: false,
  });
  return answer && typeof answer === 'object' ? answer.detail : null;
}

/** Ce qui la porte ; pour des jetons créés, tous. */
const carriersName = (infusion: Infusion, author: InfusedActor) =>
  isFigure(infusion)
    ? namesOf(figuresOf(infusion, author).map((one) => lookOf(one).name))
    : carrierName(infusion);

const figuresOf = (infusion: Infusion, author: InfusedActor) => [
  infusion,
  ...ces()
    .infusions.by(author as never)
    .filter(({ parent }) => parent === infusion.id),
];

function drawDone(message: CardMessage, card: InfusionCard, author: InfusedActor): Drawing {
  const { request, id, points = null, target = '', detail = '' } = card;
  const infusion = id === undefined ? null : ces().infusions.get(id);
  const carrier = infusion ? carriersName(infusion, author) : target;
  const line = text(points === null ? 'doneSelf' : 'done', {
    name: author.name,
    target: detail ? text('on', { item: carrier, name: detail }) : carrier,
    points: String(points),
  });
  if (!infusion) return { lines: [line, text('ended')], buttons: [] };
  // La suite se fait sur la carte de l'action.
  if (card.confirm) return { lines: [line], buttons: [] };
  const buttons: Shape[] = [];
  if (author.isOwner && canAttack(infusion)) {
    buttons.push({
      name: 'attack',
      icon: 'fa-hand-fist',
      onClick: async () => {
        await attack(author, infusion, figuresOf(infusion, author));
        return true;
      },
    });
  }
  // Sur soi, l'infusion n'a pas de points : ni à rendre, ni à déplacer.
  if (points !== null && author.isOwner) {
    buttons.push({
      name: 'undo',
      icon: 'fa-rotate-left',
      enabled: infusion.points === points && room(author) >= points,
      onClick: async () => {
        const { ok } = await ces().infusions.recover(infusion.id);
        if (!ok) warn(hasActiveGM() ? 'failed' : 'noGm');
        return !ok;
      },
    });
  }
  if (
    infusion.target === 'character' &&
    !isFigure(infusion) &&
    DETAILED.includes(infusion.surge) &&
    author.isOwner &&
    canModify(message as StoredMessage)
  ) {
    buttons.push({
      name: 'detail',
      icon: 'fa-pen',
      onClick: async () => {
        const answer = await askDetail(detail);
        if (answer !== null && answer !== detail) await updateCards(request, { detail: answer });
        return true;
      },
    });
  }
  const { item: uuid, targets = [] } = dataOf(request);
  const item = itemOf(uuid);
  const rule = infusesOf(item);
  // Ce qui est sur la carte se déplace sur la carte.
  if (points !== null && isGM() && item && rule && !rule.token && !rule.tile) {
    buttons.push({
      name: 'move',
      icon: 'fa-list',
      onClick: async () => {
        const into = infusion.location
          ? { location: infusion.location }
          : (infusion.carrier.uuid as Place);
        const choice = await askPlace({
          author,
          rule,
          targets,
          item: item.name,
          points: infusion.points,
          into,
          moving: true,
        });
        if (!choice || JSON.stringify(choice.into) === JSON.stringify(into)) return true;
        const { ok } = await ces().infusions.move(infusion.id, choice.into as InfusionInto);
        if (!ok) warn('failed');
        return true;
      },
    });
  }
  const { img } = lookOf(infusion);
  const lines = rule?.tile && !infusion.tile ? [line, text('unplaced')] : [line];
  return { lines, buttons, ...(img && { img }) };
}

export function drawCard(message: CardMessage, html: HTMLElement): void {
  const card = cardOf(message);
  const body = card && message.isContentVisible && html.querySelector('.chat-card');
  const author = card && authorOf(card.request);
  if (!body || !author) return;
  // Ni l'auteur ni les points d'un adversaire ne se disent aux joueurs.
  if (isSecret(author) && !author.isOwner) return;
  const drawing =
    card.phase === 'due'
      ? drawDue(card, author)
      : card.phase === 'done'
        ? drawDone(message, card, author)
        : { lines: [text(card.phase)], buttons: [] };
  if (!drawing) return;
  const section = document.createElement('div');
  section.className = 'cac-infusion';
  for (const line of drawing.lines) {
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    section.append(paragraph);
  }
  if (drawing.img) section.querySelector('p')?.prepend(image(drawing.img), ' ');
  const elements = drawing.buttons.map(({ name, icon, enabled = true, onClick }) =>
    cardButton(
      FEATURE,
      message,
      { className: `cac-infusion-${name}`, icon, label: text(`button.${name}`) },
      enabled,
      onClick,
    ),
  );
  // « Refuser » répond à la même question que le bouton qui le précède : ils partagent une ligne.
  if (drawing.buttons[1]?.name === 'refuse') {
    const pair = document.createElement('div');
    pair.className = 'cac-infusion-pair';
    pair.append(...elements.splice(0, 2));
    section.append(pair);
  }
  section.append(...elements);
  body.insertBefore(section, body.querySelector(':scope > .chat-card-tray'));
}
