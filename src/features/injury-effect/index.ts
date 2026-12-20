/**
 * La flèche « Apply Injury » de la carte de blessure (système 3.1.2, `chat-message.ts`, `enrichInjury`) crée une
 * blessure sans effet. Branchée sur ses hooks, cette fonction y lance la table des effets, met l'état tiré dans la
 * blessure elle-même (il disparaît avec elle) et poste une carte qui dit ce qui a été ajouté.
 */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';
import { EFFECTS_TABLE_ID, EFFECTS_TABLE_UUID, injuryState, type InjuryState } from './effects';
import * as surprised from './surprised';

const SETTING = 'injuryEffect';
/** Drapeau de la blessure et de sa carte : le message de blessure d'origine. */
const SOURCE = 'injuryEffect';
/** Le temps laissé à une blessure pour exister avant qu'un nouveau clic soit admis. */
const PENDING_MS = 5000;

declare module '@league-of-foundry-developers/foundry-vtt-types/configuration' {
  interface SettingConfig {
    'cosmere-advanced-cards.injuryEffect': boolean;
  }
}

interface Actor {
  uuid: string;
  items: Iterable<{ getFlag(scope: string, key: string): unknown }>;
  system: { immunities?: { condition?: Partial<Record<string, boolean>> } };
}

interface Injury {
  system: { duration: { remaining: number | null } };
  update(data: Record<string, unknown>): Promise<unknown>;
  createEmbeddedDocuments(type: string, data: object[], options: object): Promise<unknown>;
}

interface Message {
  id: string;
  speaker: object;
  whisper: string[];
  blind: boolean;
  getFlag(scope: string, key: string): unknown;
}

interface Roll {
  total: number;
  render(): Promise<string>;
}

interface Table {
  draw(options: { displayChat: false }): Promise<{
    roll: Roll;
    results: { description?: string; text?: string }[];
  }>;
}

interface StatusEffect {
  id: string;
  _id: string;
  name: string;
  img: string;
}

/** Les cartes dont la blessure est en cours de création sur ce client, avec l'heure du clic. */
const pending = new Map<string, number>();

const text = (key: string, data: Record<string, string> = {}) =>
  game.i18n!.format(`${MODULE_ID}.${SETTING}.${key}`, data);

export function register(): void {
  const key = `${MODULE_ID}.settings.${SETTING}`;
  game.settings!.register(MODULE_ID, SETTING, {
    name: `${key}.name`,
    hint: `${key}.hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  surprised.register();

  const hooks = Hooks as unknown as {
    on(name: string, callback: (...args: never[]) => unknown): void;
  };
  hooks.on('cosmere-rpg.preApplyInjury', (message: Message, actor: Actor) => {
    if (isActive()) return admit(message, actor);
    return true;
  });
  hooks.on('cosmere-rpg.applyInjury', (message: Message, actor: Actor, injury: Injury) => {
    if (!isActive()) return;
    void complete(message, actor, injury)
      .catch((error: unknown) => {
        logFeatureError(SETTING, error);
        ui.notifications!.warn(text('failed'));
      })
      .finally(() => pending.delete(message.id));
  });
}

export function isActive(): boolean {
  return game.settings!.get(MODULE_ID, SETTING);
}

/** La carte de blessure reste celle du système. */
export function onRenderCard(): void {}

/** Une seule blessure par carte : rend faux, ce qui arrête le système, si elle existe ou arrive. */
function admit(message: Message, actor: Actor): boolean {
  const added = [...actor.items].some((item) => item.getFlag(MODULE_ID, SOURCE) === message.id);
  if (added) ui.notifications!.warn(text('alreadyAdded'));
  if (added || Date.now() - (pending.get(message.id) ?? -PENDING_MS) < PENDING_MS) return false;
  pending.set(message.id, Date.now());
  return true;
}

/** Le résultat de la table de durée que la carte affiche : son type et son icône. */
function injuryDetails(message: Message): { type?: string; img?: string } {
  const details = message.getFlag('cosmere-rpg', 'injury.details') as
    { img?: string; flags?: Record<string, { 'injury-data'?: { type?: string } }> } | undefined;
  return { type: details?.flags?.['cosmere-rpg']?.['injury-data']?.type, img: details?.img };
}

async function complete(message: Message, actor: Actor, injury: Injury): Promise<void> {
  const { type, img } = injuryDetails(message);
  if (!type) return;
  const days = injury.system.duration.remaining ?? 0;
  // Le système ne note pas le type : sans lui, une blessure permanente s'afficherait « 0 jour ».
  await injury.update({
    // L'icône du type de blessure, celle de sa carte.
    ...(img && { img }),
    'system.type': type,
    'system.duration.initial': days,
    [`flags.${MODULE_ID}.${SOURCE}`]: message.id,
  });

  // La mort n'a pas de jet d'effet : la blessure porte l'état *Dead*.
  const dead = type === 'death';
  let roll: Roll | null = null;
  let description = '';
  let state: InjuryState | null = dead ? { status: 'dead' } : null;
  if (!dead) {
    const table = (await fromUuid(EFFECTS_TABLE_UUID as never)) as unknown as Table | null;
    if (!table) return void ui.notifications!.warn(text('noTable'));
    const draw = await table.draw({ displayChat: false });
    roll = draw.roll;
    description = draw.results[0]?.description ?? draw.results[0]?.text ?? '';
    await injury.update({ 'system.description.value': description });
    state = injuryState(EFFECTS_TABLE_ID, roll.total);
  }
  const immune = !!state && !!actor.system.immunities?.condition?.[state.status];
  const applied = state && !immune ? state : null;
  const later = applied?.status === 'surprised' && surprised.startsDisabled(actor);
  if (applied) await addState(injury, applied, later);

  const duration = dead
    ? null
    : type === 'permanent_injury'
      ? text('permanent')
      : text('days', { days: String(days) });
  const summary = [applied && stateLabel(applied), later ? text('atCombat') : null, duration]
    .filter(Boolean)
    .join(', ');
  // Le texte va dans le corps : le système remplace l'en-tête des messages, où Foundry met le `flavor`.
  const head = `<p><strong>${text('title')}</strong></p>${description ? `<p>${description}</p>` : ''}`;
  // La visibilité est celle de la carte de blessure, pas le mode de jet du client.
  await ChatMessage.create({
    speaker: message.speaker,
    whisper: [...message.whisper],
    blind: message.blind,
    content: `${head}<p>${summary}</p>${roll ? await roll.render() : ''}`,
    ...(roll && { rolls: [roll] }),
    flags: { [MODULE_ID]: { [SOURCE]: { source: message.id } } },
  } as never);
}

/** L'effet porte l'identifiant d'état du système : la fiche peut alors changer ses niveaux. */
async function addState(
  injury: Injury,
  { status, stacks }: InjuryState,
  disabled: boolean,
): Promise<void> {
  const { statusEffects } = CONFIG as unknown as { statusEffects: StatusEffect[] };
  const config = statusEffects.find((effect) => effect.id === status)!;
  await injury.createEmbeddedDocuments(
    'ActiveEffect',
    [
      {
        _id: config._id,
        name: game.i18n!.localize(config.name),
        img: config.img,
        statuses: [status],
        transfer: true,
        ...(status === 'surprised' && { disabled }),
        ...(stacks && { system: { isStackable: true, stacks } }),
      },
    ],
    { keepId: true },
  );
}

function stateLabel({ status, stacks }: InjuryState): string {
  const { statuses } = (
    CONFIG as unknown as { COSMERE: { statuses: Record<string, { label: string }> } }
  ).COSMERE;
  const label = game.i18n!.localize(statuses[status]!.label);
  return stacks ? `${label} (-${stacks})` : label;
}
