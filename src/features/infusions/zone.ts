/**
 * L'entrée dans la zone d'une infusion (#170, règle `infusion.zone` du socle, Foundry 14). Une zone à test (le sol
 * glissant) donne à qui entre une carte : son test, opposé par le module à la compétence de l'auteur ; à égalité, rien ne
 * change pour lui. Une zone sans test (le piège) : le socle pose l'état, la carte le dit d'une ligne.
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
  type CardActor,
  type CardMessage,
} from '../../cards';
import { ces, type RuleEvent, type RuleRequest } from '../../ces';
import { MODULE_ID } from '../../constants';
import { text } from './places';

export const ZONE_FLAG = 'infusionZone';
const RULE = 'infusion.zone';
const STATUS = 'prone';

/** Ce que porte la demande du socle (son `docs/api.md`, § 11). */
interface ZoneData {
  infusion: string;
  token: string;
  effect: number;
  test?: { skill: string; versus: string };
}

interface ZoneCard {
  request: RuleRequest;
  /** L'auteur, s'il y a un test à lui opposer. */
  author?: string;
  /** Les joueurs ne lisent ni son nom ni son jet. */
  secret?: boolean;
}

/** Ce que le clic a donné, noté sur qui est entré : la carte est souvent à un autre. */
interface Played {
  test?: number;
  versus?: number;
  fell?: boolean;
  /** L'état est posé : le bouton n'a plus lieu d'être. */
  applied?: boolean;
}

interface Roll {
  total: number;
}

interface ZoneActor extends CardActor {
  hasPlayerOwner?: boolean;
  getFlag(scope: string, key: string): unknown;
  setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  rollSkill(skill: string, options?: object): Promise<Roll | null>;
}

const cardOf = (message: CardMessage) =>
  message.getFlag(MODULE_ID, ZONE_FLAG) as ZoneCard | undefined;
const dataOf = ({ data }: RuleRequest) => data as unknown as ZoneData;
const actorOf = (uuid: string) => actorFromUuid<ZoneActor>(uuid);
const playedKey = (message: CardMessage) => `zonePlayed.${message.id}`;

const skillName = (skill: string) => {
  const { COSMERE } = CONFIG as unknown as {
    COSMERE?: { skills?: Record<string, { label: string } | undefined> };
  };
  const label = COSMERE?.skills?.[skill]?.label;
  return label ? game.i18n!.localize(label) : skill;
};

/** Cachés : le personnage, ou le jeton qui est entré. */
function isUnseen(actor: CardActor, { token }: ZoneData): boolean {
  const found = (
    globalThis as unknown as { fromUuidSync(uuid: string): { hidden?: boolean } | null }
  ).fromUuidSync(token);
  return !!found?.hidden || isHidden(actor.uuid);
}

/** Chez un seul client. */
export async function onZone({ rule, phase, mode, request }: RuleEvent): Promise<void> {
  if (rule !== RULE) return;
  const data = dataOf(request);
  const actor = actorOf(request.actor);
  if (!actor) return;
  if (data.test) return phase === 'due' ? postTest(actor, request, data) : undefined;
  // En manuel, l'annonce `done` suit le bouton de la carte : elle a déjà tout dit.
  if (phase === 'done' && mode === 'manual') return;
  await postCard(
    actor,
    cardContent('cac-infusion-zone', [
      text(phase === 'done' ? 'zone.caught' : 'zone.entered', { name: actor.name }),
    ]),
    isUnseen(actor, data) ? gmIds() : [],
    phase === 'due' ? { [ZONE_FLAG]: { request } satisfies ZoneCard } : {},
  );
}

async function postTest(actor: ZoneActor, request: RuleRequest, data: ZoneData): Promise<void> {
  const infusion = ces().infusions.get(data.infusion);
  const author = infusion && actorOf(infusion.author);
  if (!author) return;
  const secret =
    author.type === 'adversary' || author.hasPlayerOwner === false || isHidden(author.uuid);
  const { skill, versus } = data.test!;
  const lines = [
    text('zone.slippery', { name: actor.name }),
    text(secret ? 'zone.test' : 'zone.testAgainst', {
      skill: skillName(skill),
      versus: skillName(versus),
      author: author.name,
    }),
  ];
  await postCard(actor, cardContent('cac-infusion-zone', lines), ownerIds(actor), {
    [ZONE_FLAG]: { request, author: author.uuid, ...(secret && { secret }) } satisfies ZoneCard,
  });
}

/** Le mode du jet de l'auteur : `core.messageMode` en V14, `core.rollMode` en V13. */
function rollMode(secret: boolean): object {
  const { settings } = game as unknown as { settings: { settings?: Map<string, unknown> } };
  return settings.settings?.has('core.messageMode')
    ? { messageMode: secret ? 'blind' : 'public', rollMode: secret ? 'blindroll' : 'publicroll' }
    : { rollMode: secret ? 'blindroll' : 'publicroll' };
}

/** Lancé par le module, sans fenêtre : l'auteur peut être inconscient, mort ou sans joueur connecté. */
function rollAuthor(author: ZoneActor, skill: string, secret: boolean): Promise<Roll | null> {
  return author.rollSkill(skill, {
    configurable: false,
    // Un jet caché reste affiché « en privé » avec son locuteur : il ne doit pas nommer l'auteur.
    ...(secret && { speaker: { alias: text('zone.floor') } }),
    ...rollMode(secret),
  });
}

/** Le personnage tombe. La zone quittée ou finie depuis, le socle ne la joue plus : l'état est posé quand même. */
async function fall(actor: ZoneActor, request: RuleRequest): Promise<boolean> {
  if (ces().states.has(actor, STATUS)) return true;
  if (await ces().rules.run(request)) return true;
  const result = await ces().states.apply(actor, STATUS, {
    reason: { rule: RULE, label: text('zone.floor') },
  });
  if (result.ok) return true;
  ui.notifications!.warn(text(`warnings.${hasActiveGM() ? 'failed' : 'noGm'}`));
  return false;
}

async function test(message: CardMessage, card: ZoneCard, actor: ZoneActor): Promise<boolean> {
  const author = actorOf(card.author!);
  if (!author) {
    ui.notifications!.warn(text('warnings.failed'));
    return true;
  }
  const { skill, versus } = dataOf(card.request).test!;
  const own = await actor.rollSkill(skill);
  // Fenêtre fermée : rien n'est joué.
  if (!own) return true;
  const other = await rollAuthor(author, versus, !!card.secret);
  if (!other) return true;
  const played: Played = { test: own.total, versus: other.total, fell: own.total < other.total };
  // Noté avant de poser l'état : un échec de la pose laisse le bouton « à terre ».
  await actor.setFlag(MODULE_ID, playedKey(message), played);
  if (played.fell && ces().rules.mode(RULE) === 'auto') {
    await apply(message, actor, card.request, played);
  }
  return false;
}

async function apply(
  message: CardMessage,
  actor: ZoneActor,
  request: RuleRequest,
  played: Played,
): Promise<boolean> {
  if (!(await fall(actor, request))) return true;
  await actor.setFlag(MODULE_ID, playedKey(message), { ...played, applied: true });
  return false;
}

function resultLine(card: ZoneCard, played: Played): string {
  const { skill, versus } = dataOf(card.request).test!;
  const seen = !card.secret || game.user!.isGM;
  return text(played.fell ? 'zone.fell' : 'zone.stood', {
    roll: seen
      ? text('zone.against', {
          skill: skillName(skill),
          test: String(played.test),
          versus: skillName(versus),
          opposed: String(played.versus),
        })
      : text('zone.roll', { skill: skillName(skill), test: String(played.test) }),
  });
}

const line = (content: string) => {
  const paragraph = document.createElement('p');
  paragraph.textContent = content;
  return paragraph;
};

export function drawZone(message: CardMessage, html: HTMLElement): void {
  const card = cardOf(message);
  const body = card && message.isContentVisible && html.querySelector('.cac-infusion-zone');
  const actor = card && actorOf(card.request.actor);
  if (!body || !actor) return;
  const { request, author, secret } = card;
  if (secret && game.user!.isGM) {
    const name = actorOf(author!)?.name;
    const { versus } = dataOf(request).test!;
    if (name) body.append(line(text('zone.author', { versus: skillName(versus), author: name })));
  }
  if (!actor.isOwner) return;
  const played = actor.getFlag(MODULE_ID, playedKey(message)) as Played | undefined;
  const button = (name: string, icon: string, label: string, onClick: () => Promise<boolean>) =>
    cardButton(
      'infusions',
      message,
      { className: `cac-infusion-zone-${name}`, icon, label },
      true,
      onClick,
    );
  if (!author) {
    if (played?.applied) return;
    body.append(
      button('apply', 'fa-hand', text('button.caught'), async () => {
        if (!(await ces().rules.run(request))) {
          ui.notifications!.warn(text(`warnings.${hasActiveGM() ? 'failed' : 'noGm'}`));
          return true;
        }
        await actor.setFlag(MODULE_ID, playedKey(message), { applied: true } satisfies Played);
        return false;
      }),
    );
    return;
  }
  if (!played) {
    const label = text('button.test', { skill: skillName(dataOf(request).test!.skill) });
    body.append(button('test', 'fa-dice-d20', label, () => test(message, card, actor)));
    return;
  }
  body.append(line(resultLine(card, played)));
  if (played.fell && !played.applied) {
    body.append(
      button('apply', 'fa-person-falling', text('button.prone'), () =>
        apply(message, actor, request, played),
      ),
    );
  }
}
