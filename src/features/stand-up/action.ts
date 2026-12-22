/** L'action « Se relever » : présente sur le personnage tant qu'il est Prone, avec toujours le même identifiant. */
import { MODULE_ID } from '../../constants';
import { logFeatureError } from '../log';

export const STAND_UP_ID = 'cac-stand-up';
const PACK = `${MODULE_ID}.actions`;
/** Celui du document du compendium : la macro de la barre de raccourcis désigne l'action par son UUID. */
export const DOCUMENT_ID = 'cacStandUpAction';

interface ActorItem {
  id: string;
  system: { id?: string };
}

export interface StandUpActor {
  uuid: string;
  type: string;
  pack?: string | null;
  isOwner: boolean;
  statuses: Set<string>;
  items: Iterable<ActorItem>;
  createEmbeddedDocuments(type: 'Item', data: object[], options: object): Promise<unknown>;
  deleteEmbeddedDocuments(type: 'Item', ids: string[]): Promise<unknown>;
}

interface PackItem {
  system: { id?: string };
  toObject(): { name: string; system: { description: object } };
}

const text = (key: string) => game.i18n!.localize(`${MODULE_ID}.standUp.action.${key}`);

/** L'action du compendium, dans la langue du client qui l'ajoute. */
async function actionData(): Promise<object | null> {
  const documents = (await game.packs!.get(PACK)!.getDocuments()) as unknown as PackItem[];
  const source = documents.find((document) => document.system.id === STAND_UP_ID)?.toObject();
  if (!source) return null;
  const description = text('description');
  return {
    ...source,
    _id: DOCUMENT_ID,
    name: text('name'),
    system: {
      ...source.system,
      description: { value: description, chat: description, short: description },
    },
  };
}

async function apply(actor: StandUpActor, enabled: boolean): Promise<void> {
  const present = [...actor.items].filter((item) => item.system.id === STAND_UP_ID);
  if (enabled && actor.statuses.has('prone')) {
    if (present.length) return;
    const data = await actionData();
    if (data) await actor.createEmbeddedDocuments('Item', [data], { keepId: true });
    return;
  }
  if (present.length) {
    await actor.deleteEmbeddedDocuments(
      'Item',
      present.map(({ id }) => id),
    );
  }
}

/** Une écriture à la fois par acteur : deux changements rapprochés ne créent pas l'action deux fois. */
const queues = new Map<string, Promise<void>>();

/** Met l'action du personnage en accord avec son état. Les autres types d'acteurs ne sont pas concernés. */
export function syncAction(actor: StandUpActor, enabled: boolean): Promise<void> {
  if (actor.type !== 'character' || actor.pack) return Promise.resolve();
  const next = (queues.get(actor.uuid) ?? Promise.resolve())
    .then(() => apply(actor, enabled))
    .catch((error: unknown) => logFeatureError('standUp', error));
  queues.set(actor.uuid, next);
  void next.then(() => {
    if (queues.get(actor.uuid) === next) queues.delete(actor.uuid);
  });
  return next;
}
