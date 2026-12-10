// Connexion à Foundry : un contexte de navigateur, donc une session, par utilisateur.
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { MODULE_ID } from './world';

/** Foundry refuse les écrans trop petits. */
export const VIEWPORT = { width: 1600, height: 900 };

export interface Session {
  context: BrowserContext;
  page: Page;
  /** Erreurs de console et exceptions, avec l'adresse du fichier en cause. */
  errors: string[];
}

export const moduleErrors = ({ errors }: Session) =>
  errors.filter((error) => error.includes(MODULE_ID));

export async function waitForReady(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof game !== 'undefined' && game.ready === true, null, {
    timeout: 90_000,
  });
}

/** Rejoint le monde, sans canvas sauf demande. */
export async function join(
  browser: Browser,
  baseURL: string,
  userName: string,
  { canvas: withCanvas = false } = {},
): Promise<Session> {
  const context = await browser.newContext({ baseURL, viewport: VIEWPORT });
  // Réglage client : posé avant le chargement, il évite un rechargement.
  await context.addInitScript(
    (noCanvas) => localStorage.setItem('core.noCanvas', noCanvas),
    String(!withCanvas),
  );
  const page = await context.newPage();

  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`);
  });

  await page.goto('/join');
  await page.selectOption('select[name="userid"]', { label: userName });
  await page.click('button[name="join"]');
  await waitForReady(page);
  if (withCanvas) await page.waitForFunction(() => canvas.ready === true);
  return { context, page, errors };
}

/** Quitte proprement : sans déconnexion, l'utilisateur reste « pris » sur la page de connexion. */
export async function leave({ context }: Session): Promise<void> {
  await context.close();
}
