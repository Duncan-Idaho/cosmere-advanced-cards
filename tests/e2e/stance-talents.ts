// Depuis le socle 1.7.2, une posture notée par le système ne compte que si le personnage a l'objet qui la porte : un essai
// qui pose le mode lui-même donne d'abord ce talent. Wind, Stone et Blood n'en ont pas dans le pack du système.
import type { Page } from '@playwright/test';

/** Donne au personnage un talent portant cette posture, s'il n'en a pas. Il porte son `system.id` pour nom. */
export const giveStance = (gm: Page, actor: string, stance: string) =>
  gm.evaluate(
    async ({ actor, stance }) => {
      const document = game.actors.getName(actor);
      const carried = document.items.some(
        (item: any) => item.system.id === stance && item.system.modality === 'stance',
      );
      if (carried) return;
      await document.createEmbeddedDocuments('Item', [
        { name: stance, type: 'talent', system: { id: stance, modality: 'stance' } },
      ]);
    },
    { actor, stance },
  );
