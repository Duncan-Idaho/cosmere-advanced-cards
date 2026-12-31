/**
 * Les infusions au fil des tours (#167) : en manuel, la carte du début du tour de l'auteur (arrêter, réinfuser, dépenser) ;
 * le compte rendu de ce qui a été dépensé ; les fins ; la gratuité à juger. Le socle tient la dépense et ses règles, et
 * fait en auto sa propre fenêtre du début du tour (son `docs/api.md`, § 11).
 */
import {
  actorFromUuid,
  cardButton,
  cardContent,
  hasActiveGM,
  isHidden,
  ownerIds,
  postCard,
  type CardMessage,
} from '../../cards';
import {
  ces,
  CES_ID,
  type Infusion,
  type InfusionChange,
  type RuleEvent,
  type RuleRequest,
  type TurnEvent,
} from '../../ces';
import { MODULE_ID } from '../../constants';
import { BROKEN } from './broken';
import { attack, canAttack, image, isFigure, lookOf, namesOf } from './figure';
import { carrierActor, carrierName, isSecret, text, type InfusedActor } from './places';

export const TURN_FLAG = 'infusionTurn';
const FEATURE = 'infusions';
const UPKEEP = 'infusion.upkeep';
const REINFUSE = 'ces-reinfuse';
const CLASS = 'cac-infusion-card';
/** Le temps que le compte rendu d'une dépense reprenne les fins qu'elle a causées. */
const END_DELAY = 1500;

/** Ce que garde une carte : `turn`, celle du début du tour ; `ask`, la gratuité à juger ; `due`, le reste à dépenser ; `report`, le compte rendu. */
interface TurnCard {
  kind: 'turn' | 'ask' | 'due' | 'report';
  actor: string;
  combat?: string;
  round?: number;
  /** La demande que le socle attend ; absente : rien à dépenser ce tour. */
  request?: RuleRequest;
  /** Du compte rendu : celles dont les jetons peuvent attaquer ce tour. */
  attackers?: string[];
}

interface TurnActor extends InfusedActor {
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  useItem(item: object): Promise<unknown>;
}

const cardOf = (message: CardMessage) =>
  message.getFlag(MODULE_ID, TURN_FLAG) as TurnCard | undefined;

const messages = () =>
  (game as unknown as { messages: { contents: CardMessage[] } }).messages.contents;

const isManual = () => ces().rules.mode(UPKEEP) === 'manual';
const idsOf = ({ data }: RuleRequest): string[] => (data.infusions as string[] | undefined) ?? [];
const actorOf = (uuid: string) => actorFromUuid<TurnActor>(uuid);

/** Le MJ actif ; sans lui, celui qui a fait le geste. */
const writes = (user: string) =>
  hasActiveGM()
    ? !!(game as unknown as { users: { activeGM?: { isSelf?: boolean } } }).users.activeGM?.isSelf
    : user === game.user!.id;

const surgeName = ({ surge }: Infusion) => {
  const { COSMERE } = CONFIG as unknown as {
    COSMERE?: { skills?: Record<string, { label: string } | undefined> };
  };
  const label = COSMERE?.skills?.[surge]?.label;
  return label ? game.i18n!.localize(label) : surge;
};

const investitureOf = (actor: InfusedActor) => actor.system?.resources?.inv?.value ?? 0;

const withOthers = (infusion: Infusion, all: readonly Infusion[]) => [
  infusion,
  ...all.filter(({ parent }) => parent === infusion.id),
];

/** Les porteurs d'une infusion : l'origine, puis ses cibles en plus. */
const carriersOf = (infusion: Infusion, all: readonly Infusion[]) =>
  namesOf(
    withOthers(infusion, all).map((one) =>
      one.target === 'self' ? text('turn.self') : lookOf(one).name,
    ),
  );

const describe = (infusion: Infusion, all: readonly Infusion[]) =>
  text('turn.one', { surge: surgeName(infusion), carrier: carriersOf(infusion, all) });

/** Les infusions de l'auteur, sans les cibles en plus, dites avec leur origine. */
const rootsOf = (all: readonly Infusion[]) => all.filter(({ parent }) => !parent);

const authored = (actor: InfusedActor) => ces().infusions.by(actor as never) as Infusion[];

/** Déjà comptée pour ce round : la dépense n'a plus rien à lui prendre. */
const counted = ({ last }: Infusion, { combat, data }: RuleRequest) =>
  last?.combat === combat && (last?.round ?? -1) >= (data.round as number);

const post = (actor: InfusedActor, lines: string[], card?: TurnCard) =>
  postCard(
    actor,
    cardContent(CLASS, lines),
    // Ni l'auteur ni les points d'un adversaire ne se disent aux joueurs.
    ownerIds(actor),
    card ? { [TURN_FLAG]: card } : {},
  );

// Ce que le socle annonce

/** Les demandes de dépense annoncées avant le tour : la carte du début de tour les reprend. */
const waiting = new Map<string, RuleRequest>();

/** Chez le MJ actif, une fois l'étape réglée, dépense annoncée comprise. */
export async function onTurn({ step, combat, round, actor: uuid }: TurnEvent): Promise<void> {
  if (step !== 'turnStart' || !uuid) return;
  const key = `${combat} ${uuid}`;
  const found = waiting.get(key);
  const request = found?.data.round === round ? found : undefined;
  waiting.delete(key);
  if (!isManual()) return;
  const actor = actorOf(uuid);
  if (!actor || !authored(actor).length) return;
  // Le second tour d'un boss ne redit rien.
  const said = messages().some((message) => {
    const card = cardOf(message);
    return (
      card?.kind === 'turn' && card.actor === uuid && card.combat === combat && card.round === round
    );
  });
  if (said) return;
  await post(actor, [text('turn.title', { name: actor.name })], {
    kind: 'turn',
    actor: uuid,
    combat,
    round,
    ...(request && { request }),
  });
}

/** Chez un seul client : celui qui joue la règle. */
export async function onUpkeep({ rule, phase, request, label }: RuleEvent): Promise<void> {
  if (rule !== UPKEEP) return;
  const actor = actorOf(request.actor);
  if (!actor) return;
  if (phase === 'done') return report(actor, request, label);
  const card = { actor: actor.uuid, request };
  if (request.data.ask) return post(actor, [label], { kind: 'ask', ...card });
  const combats = (
    game as unknown as {
      combats: { get(id: string): { combatant?: { actor?: { uuid: string } | null } } | undefined };
    }
  ).combats;
  const turn = combats.get(request.combat ?? '')?.combatant?.actor?.uuid;
  // Au tour de l'auteur, la carte du tour la porte ; à la fin du round ou à sa mort, une carte à elle.
  if (!request.data.death && turn === request.actor) {
    waiting.set(`${request.combat} ${request.actor}`, request);
    return;
  }
  await post(actor, [label], { kind: 'due', ...card });
}

/** Les fins causées par la dépense, le temps que son compte rendu les reprenne. */
const ended = new Map<string, Infusion>();

/** Ce qui a été dépensé et ce qui a fini. */
async function report(actor: InfusedActor, request: RuleRequest, label: string): Promise<void> {
  // La carte « Décider plus tard » du socle montre déjà ce résultat.
  if (request.data.reported) {
    for (const id of idsOf(request)) ended.delete(id);
    return;
  }
  const all = authored(actor);
  const lines = idsOf(request).flatMap((id) => {
    const gone = ended.get(id);
    if (gone) {
      ended.delete(id);
      return [text('turn.over', { infusion: describe(gone, all) })];
    }
    const infusion = all.find((one) => one.id === id);
    if (!infusion || infusion.parent) return [];
    const name = describe(infusion, all);
    return [
      infusion.points === null
        ? text('turn.kept', { infusion: name })
        : text('turn.left', { infusion: name, points: String(infusion.points) }),
    ];
  });
  const attackers = idsOf(request).filter((id) => {
    const infusion = all.find((one) => one.id === id);
    return infusion && !infusion.parent && canAttack(infusion);
  });
  // En manuel, la carte du tour a déjà les boutons.
  const card =
    attackers.length && !isManual()
      ? { kind: 'report' as const, actor: actor.uuid, attackers }
      : undefined;
  await post(actor, [label, ...lines], card);
}

/** Chez tous les clients. */
export async function onEnd({ change, before, reason, user }: InfusionChange): Promise<void> {
  if (change !== 'ended' || !before || !writes(user)) return;
  const gone = before as Infusion;
  const actor = actorOf(gone.author);
  if (reason.rule === UPKEEP) {
    ended.set(gone.id, gone);
    await new Promise((resolve) => setTimeout(resolve, END_DELAY));
    // Reprise par le compte rendu.
    if (!ended.delete(gone.id)) return;
  }
  const host = actor ?? (carrierActor(gone) as TurnActor | null);
  if (!host) return;
  // Finis avec le premier jeton : sa ligne suffit.
  if (gone.parent && isFigure(gone) && !ces().infusions.get(gone.parent)) return;
  const over = reason.rule === BROKEN ? 'turn.broken' : 'turn.ended';
  const line = text(gone.target === 'self' ? 'turn.endedSelf' : over, {
    name: actor?.name ?? '',
    carrier: gone.target === 'self' ? '' : carrierName(gone),
    surge: surgeName(gone),
  });
  const carrier = gone.location ? null : carrierActor(gone);
  const whisper = isSecret(host) || (carrier && isHidden(carrier.uuid)) ? ownerIds(host) : [];
  await postCard(host, cardContent(CLASS, [line]), whisper, {});
}

// Dessiner

interface Line {
  text: string;
  /** Le jeton ou la tuile. */
  img?: string;
  /** Ses jetons peuvent attaquer. */
  attacker?: Infusion;
  /** Une infusion sur soi, à arrêter. */
  stop?: string;
}

function linesOf(card: TurnCard, actor: InfusedActor): Line[] {
  const all = authored(actor);
  const due = card.request && new Set(idsOf(card.request));
  const lines = rootsOf(all).map((infusion) => {
    const { points, upkeep, id } = infusion;
    const { img } = lookOf(infusion);
    const falls = !!due?.has(id) && !counted(infusion, card.request!);
    const free = upkeep.free === 'always' && investitureOf(actor) >= 1;
    const state = [
      ...(points === null ? [] : [text('turn.points', { points: String(points) })]),
      ...(free ? [text('turn.free')] : []),
      ...(falls && (points === null ? investitureOf(actor) < 1 : points <= 1)
        ? [text('turn.ending')]
        : []),
    ];
    return {
      text: [describe(infusion, all), ...state].join(' · '),
      ...(img && { img }),
      ...(actor.isOwner && canAttack(infusion) && { attacker: infusion }),
      ...(points === null && actor.isOwner && { stop: id }),
    };
  });
  return lines.length ? lines : [{ text: text('turn.none') }];
}

const warn = (key: string) => void ui.notifications!.warn(text(`warnings.${key}`));

/**
 * Rend vrai si la demande n'a rien fait : le bouton peut resservir. Le socle refuse toute la demande si une infusion
 * citée a fini depuis son annonce : elles en sont retirées.
 */
async function run(request: RuleRequest, actor: InfusedActor): Promise<boolean> {
  const alive = new Set(authored(actor).map(({ id }) => id));
  const infusions = idsOf(request).filter((id) => alive.has(id));
  if (await ces().rules.run({ ...request, data: { ...request.data, infusions } })) return false;
  warn(hasActiveGM() ? 'failed' : 'noGm');
  return true;
}

/** L'action du socle : son usage ouvre sa fenêtre, qui vérifie la portée et compte l'action. */
async function reinfuse(actor: TurnActor): Promise<void> {
  const own = [...(actor.items ?? [])].find(
    (item) => (item as { system?: { id?: string } }).system?.id === REINFUSE,
  );
  const action = own ?? (await packAction());
  if (!action) return warn('noAction');
  await actor.useItem(action);
}

async function packAction(): Promise<object | null> {
  const { packs } = game as unknown as {
    packs: {
      get(id: string): { getDocuments(): Promise<{ system: { id?: string } }[]> } | undefined;
    };
  };
  const documents = await packs.get(`${CES_ID}.actions`)?.getDocuments();
  return documents?.find(({ system }) => system.id === REINFUSE) ?? null;
}

const dismissedKey = (message: CardMessage) => `infusionFree.${message.id}`;

/** La dernière carte du tour de cet auteur : les anciennes ne servent plus. */
const isLatest = (message: CardMessage, { actor }: TurnCard) =>
  messages()
    .filter((one) => {
      const card = cardOf(one);
      return card?.kind === 'turn' && card.actor === actor;
    })
    .at(-1)?.id === message.id;

export function drawTurnCard(message: CardMessage, html: HTMLElement): void {
  const card = cardOf(message);
  const body = card && message.isContentVisible && html.querySelector(`.${CLASS}`);
  const actor = card && actorOf(card.actor);
  if (!body || !actor) return;
  const button = (
    name: string,
    icon: string,
    label: string,
    enabled: boolean,
    onClick: () => Promise<boolean | void>,
  ) =>
    cardButton(
      FEATURE,
      message,
      { className: `cac-infusion-${name}`, icon, label },
      enabled,
      onClick,
    );
  const { kind, request } = card;
  const pending =
    !!request &&
    authored(actor).some((one) => idsOf(request).includes(one.id) && !counted(one, request));

  const attackButton = (infusion: Infusion, label: string) =>
    button('attack', 'fa-hand-fist', label, true, async () => {
      await attack(actor, infusion, withOthers(infusion, authored(actor)));
      return true;
    });

  if (kind === 'report') {
    if (!actor.isOwner) return;
    const all = authored(actor);
    for (const infusion of all.filter(({ id }) => card.attackers?.includes(id))) {
      const name = carriersOf(infusion, all);
      body.append(attackButton(infusion, text('button.attackWith', { name })));
    }
    return;
  }

  if (kind === 'turn') {
    const latest = isLatest(message, card);
    for (const line of linesOf(card, actor)) {
      const paragraph = document.createElement('p');
      paragraph.textContent = line.text;
      if (line.img) paragraph.prepend(image(line.img), ' ');
      if (line.attacker && latest) {
        paragraph.append(' ', attackButton(line.attacker, text('button.attack')));
      }
      if (line.stop && latest) {
        const id = line.stop;
        paragraph.append(
          ' ',
          button('stop', 'fa-stop', text('button.stop'), true, async () => {
            const { ok } = await ces().infusions.end(id);
            if (!ok) warn(hasActiveGM() ? 'failed' : 'noGm');
            return !ok;
          }),
        );
      }
      body.append(paragraph);
    }
    if (!actor.isOwner || !latest) return;
    if (authored(actor).some(({ points }) => points !== null)) {
      const hint = document.createElement('p');
      hint.textContent = text('turn.hint');
      body.append(
        hint,
        button('reinfuse', 'fa-rotate', text('button.reinfuse'), true, async () => {
          await reinfuse(actor);
          return true;
        }),
      );
    }
    if (request) {
      body.append(
        button('spend', 'fa-hourglass-half', text('button.spend'), pending, () =>
          run(request, actor),
        ),
      );
    }
    return;
  }

  if (!actor.isOwner || !request) return;
  const dismissed = !!actor.getFlag(MODULE_ID, dismissedKey(message));
  body.append(
    button('spend', 'fa-hourglass-half', text('button.spend'), pending && !dismissed, () =>
      run(request, actor),
    ),
  );
  if (kind === 'ask') {
    body.append(
      button('free', 'fa-gift', text('button.free'), pending && !dismissed, async () => {
        await actor.setFlag(MODULE_ID, dismissedKey(message), true);
      }),
    );
  }
}
