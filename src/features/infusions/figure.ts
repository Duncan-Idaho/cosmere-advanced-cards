/**
 * Les infusions que l'on voit sur la carte (#171) : le jeton créé d'une illusion ou d'un objet animé, la tuile d'une
 * illusion simple. Le socle les crée, les place et les retire ; ici, leur nom et leur image, leur attaque, et ce qui
 * trahirait aux joueurs l'illusion d'un PNJ.
 */
import { cardTargets, type AttackMessage, type CardTarget, type Defense } from '../../attack-cards';
import { actorFromUuid, gmIds, type CardMessage } from '../../cards';
import { ces, CES_ID, type Infusion, type InfusionRule } from '../../ces';
import { MODULE_ID } from '../../constants';
import { rollFrom } from '../../roll-sources/stand-in';
import { GM_ONLY_FLAG } from '../zero-health/gm-only';
import { askButton } from './ask';
import { carrierName, isSecret, text, type InfusedActor } from './places';

interface Token {
  uuid: string;
  actorId: string | null;
  actor: FigureActor | null;
  _source: { name: string; texture: { src: string } };
}

interface FigureActor extends InfusedActor {
  img?: string;
  flags?: Record<string, { infusion?: string } | undefined>;
  getDependentTokens?(): Token[];
}

interface Source {
  uuid: string;
  actor?: InfusedActor | null;
}

const documentAt = <T>(uuid: string) =>
  (globalThis as unknown as { fromUuidSync(uuid: string, options: object): T | null }).fromUuidSync(
    uuid,
    { strict: false },
  );

/** Son porteur est un jeton créé pour elle. */
export const isFigure = ({ madeCarrier, carrier }: Infusion) =>
  !!madeCarrier && carrier.type === 'actor';

/** L'infusion pour laquelle le socle a créé ce personnage (son `docs/api.md`, § 11). */
export const createdFor = (actor: object | null): string | undefined =>
  (actor as FigureActor | null)?.flags?.[CES_ID]?.infusion;

/** Ce que dit l'action qui l'a posée. */
export function ruleOf(infusion: Infusion): InfusionRule | null {
  const origin = documentAt<{ origin?: string | null }>(infusion.effect)?.origin;
  const item = origin ? documentAt<Source>(origin) : null;
  return (item && ces().catalog.find(item as never)?.infuses) ?? null;
}

const tokensOf = ({ carrier }: Infusion): Token[] =>
  actorFromUuid<FigureActor>(carrier.uuid)?.getDependentTokens?.() ?? [];

export interface Look {
  name: string;
  /** Absente : rien ne la montre sur la carte. */
  img?: string;
}

/** Le nom et l'image du jeton ou de la tuile, tels que la table les voit. */
export function lookOf(infusion: Infusion): Look {
  const name = carrierName(infusion);
  if (isFigure(infusion)) {
    // Les données enregistrées : pendant un changement animé, le document dit encore l'ancienne image.
    const source = tokensOf(infusion)[0]?._source;
    if (source) return { name: source.name, img: source.texture.src };
    const img = actorFromUuid<FigureActor>(infusion.carrier.uuid)?.img;
    return { name, ...(img && { img }) };
  }
  const src =
    infusion.tile && documentAt<{ texture?: { src?: string } }>(infusion.tile)?.texture?.src;
  return { name, ...(src && { img: src }) };
}

/** Plusieurs jetons pareils : leur nom une fois, et combien. */
export function namesOf(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => (count > 1 ? text('times', { name, count: String(count) }) : name))
    .join(', ');
}

export function image(src: string): HTMLImageElement {
  const element = document.createElement('img');
  element.className = 'cac-infusion-look';
  element.src = src;
  element.alt = '';
  return element;
}

// Attaquer

/** L'investiture des jetons lui prête un corps : elle a une santé, et peut attaquer. */
export const canAttack = (infusion: Infusion) =>
  isFigure(infusion) && !!ruleOf(infusion)?.token?.solid;

interface Attacker extends InfusedActor {
  system?: InfusedActor['system'] & { skills?: Record<string, { rank?: number } | undefined> };
  useItem(item: object): Promise<unknown>;
}

/** Deux dés, du d4 au premier rang au d12 au cinquième. */
export const attackFormula = (ranks: number) => `2d${2 + 2 * Math.min(5, Math.max(1, ranks))}`;

/** Les attaques lancées ici depuis l'illusion d'un PNJ, par l'UUID de leur action d'un instant. */
const secretAttacks = new Set<string>();

/** Le jeton sélectionné, s'il est l'un d'eux ; sinon le premier : c'est de lui que se mesure la portée. */
function strikerOf(infusions: readonly Infusion[]): Token | undefined {
  const tokens = infusions.flatMap(tokensOf);
  const selected = new Set(
    (canvas?.tokens?.controlled ?? []).map(({ document }) => (document as { uuid: string }).uuid),
  );
  return tokens.find(({ uuid }) => selected.has(uuid)) ?? tokens[0];
}

/**
 * L'attaque de mêlée d'une illusion physique ou d'un objet animé : 1 action de l'auteur, lancée avec sa surge. L'action
 * n'existe que le temps du jet, rien n'est ajouté à sa fiche.
 */
export async function attack(
  author: InfusedActor,
  infusion: Infusion,
  others: readonly Infusion[],
): Promise<void> {
  const solid = ruleOf(infusion)?.token?.solid;
  if (!solid) return;
  const { name, img } = lookOf(infusion);
  // L'arme d'une illusion est ce que l'auteur imagine ; un objet animé frappe de tout son poids.
  const type =
    infusion.surge === 'tsn'
      ? 'impact'
      : await askButton(text('attack.title', { name }), text('attack.weapon'), [
          { action: 'keen', label: text('attack.keen') },
          { action: 'impact', label: text('attack.impact') },
        ]);
  if (!type) return;
  const attacker = author as Attacker;
  const skill = infusion.surge;
  const Item = (
    CONFIG as unknown as {
      Item: { documentClass: new (data: object, context: object) => Source };
    }
  ).Item.documentClass;
  const action = new Item(
    {
      _id: foundry.utils.randomID(),
      name: text('attack.name', { name }),
      type: 'action',
      ...(img && { img }),
      system: {
        id: `${MODULE_ID}-figure`,
        type: 'basic',
        description: { value: '', chat: '', short: '' },
        // La compétence a changé de place avec le système 3.2.0.
        activation: { type: 'skill_test', cost: { type: 'act', value: 1 }, skill },
        skillTest: { skill },
        damage: {
          formula: attackFormula(attacker.system?.skills?.[solid]?.rank ?? 1),
          type,
          skill,
        },
      },
    },
    { parent: author },
  );
  const token = strikerOf([infusion, ...others]);
  if (token) rollFrom(action, token.uuid);
  if (isSecret(author)) secretAttacks.add(action.uuid);
  try {
    await attacker.useItem(action);
  } finally {
    secretAttacks.delete(action.uuid);
  }
}

// Ne pas trahir l'illusion d'un PNJ

export const DECOY_FLAG = 'decoys';

interface NewMessage {
  flags: Record<string, { message?: { item?: string; targets?: CardTarget[] } } | undefined>;
  updateSource(changes: object): void;
}

const DEFENSES = ['phy', 'cog', 'spi'] as const satisfies readonly Defense[];
/** Celle de tout personnage sans attribut. */
const PLAIN = { phy: 10, cog: 10, spi: 10 };

interface Defended extends FigureActor {
  system?: FigureActor['system'] & { defenses?: Record<Defense, { value: number }> };
}

/** Les défenses du personnage dont l'illusion a l'apparence ; sans lui, des défenses ordinaires. */
function plausible({ carrier }: Infusion): CardTarget['def'] {
  const token = actorFromUuid<FigureActor>(carrier.uuid)?.getDependentTokens?.()[0];
  const src = token?._source.texture.src;
  const tokens = [
    ...((game as unknown as { scenes: Iterable<{ tokens: Iterable<Token> }> }).scenes ?? []),
  ].flatMap((scene) => [...scene.tokens]);
  const model = tokens.find(
    ({ actor, _source }) => src && _source.texture.src === src && actor && !createdFor(actor),
  )?.actor as Defended | undefined;
  const defenses = model?.system?.defenses;
  if (!defenses) return PLAIN;
  return { phy: defenses.phy.value, cog: defenses.cog.value, spi: defenses.spi.value };
}

/** Une illusion de lumière n'a aucune défense : la carte de qui l'attaque le dirait. */
function decoysFor(targets: readonly CardTarget[]): CardTarget[] {
  return targets.flatMap(({ uuid, def }) => {
    if (DEFENSES.some((defense) => def[defense])) return [];
    const id = createdFor(actorFromUuid(uuid));
    const infusion = id === undefined ? null : ces().infusions.get(id);
    const author = infusion && actorFromUuid<InfusedActor>(infusion.author);
    return author && isSecret(author) ? [{ uuid, def: plausible(infusion) }] : [];
  });
}

/** L'action d'un PNJ qui crée ce que les joueurs doivent croire vrai. */
function isSecretUse(uuid: string): boolean {
  const item = documentAt<Source>(uuid);
  const infuses = item && ces().catalog.find(item as never)?.infuses;
  return !!(infuses?.token || infuses?.tile) && !!item?.actor && isSecret(item.actor);
}

/** À la création d'un message, chez qui le crée. */
export function keepSecret(message: NewMessage): void {
  const { item, targets } = message.flags['cosmere-rpg']?.message ?? {};
  if (item && (secretAttacks.has(item) || isSecretUse(item))) {
    // Foundry montrerait aux joueurs un jet chuchoté, sans son résultat : la marque le cache en entier.
    message.updateSource({
      whisper: gmIds(),
      blind: false,
      sound: null,
      [`flags.${MODULE_ID}.${GM_ONLY_FLAG}`]: true,
    });
  }
  const decoys = decoysFor(targets ?? []);
  if (decoys.length) message.updateSource({ [`flags.${MODULE_ID}.${DECOY_FLAG}`]: decoys });
}

/** Les joueurs lisent des défenses ordinaires ; le MJ, les vraies. */
export function drawDecoys(message: CardMessage & AttackMessage, html: HTMLElement): void {
  if (game.user!.isGM) return;
  const decoys = message.getFlag(MODULE_ID, DECOY_FLAG) as CardTarget[] | undefined;
  if (!decoys?.length || !cardTargets(message).length) return;
  const total = message.d20Rolls[0]?.total ?? 0;
  for (const { uuid, def } of decoys) {
    const results = html.querySelectorAll(`li.target[data-uuid="${uuid}"] .result`);
    DEFENSES.forEach((defense, index) => {
      const cell = results[index];
      if (!cell) return;
      const mark = document.createElement('i');
      mark.className = total >= def[defense] ? 'fas fa-check success' : 'fas fa-times failure';
      cell.replaceChildren(`${def[defense]} `, mark);
    });
  }
}
