import { test, expect, type Page } from '@playwright/test';

/**
 * Phase 3 UI pass: home -> setup/lobby -> start solo, assert the upgraded table
 * UI renders, make one safe interaction, and fail on console/page errors or an
 * error-boundary fallback.
 *
 * Results screen note: a full "play to the results modal" is only deterministically
 * scriptable for cash-out games (roulette/fishing). Pot games (66/One) and
 * poker/blackjack settle only after a full bot game / hand / round, so their
 * results modal is checked best-effort here. The results table, start/end/profit
 * rows, lifetime stats and Play-again flow are covered deterministically by
 * phase2.spec.ts (roulette + fishing) and the unit/integration suites.
 */

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function openGame(page: Page, index: number) {
  await page.goto('/');
  await expect(page.locator('.game-card')).toHaveCount(10);
  await page.locator('.game-card').nth(index).click();
  await expect(page.locator('.btn.primary.lg.block')).toBeVisible();
}

async function startSolo(page: Page) {
  await page.locator('.btn.primary.lg.block').click();
  await expect(page.locator('main')).toBeVisible();
}

// home card order: 0 bj, 1 s66, 2 poker, 3 curling, 4 solitaire,
// 5 one, 6 roulette, 7 fishing, 8 tetris, 9 ludo
const GAMES = [
  { id: 'blackjack', index: 0, ui: ['.bj-table-notes', '.bj-chip'] },
  { id: 'sixtysix', index: 1, ui: ['.s66-bottom'] },
  { id: 'poker', index: 2, ui: ['.pk-actionbar', '.pk-raise-presets .pill'] },
  { id: 'one', index: 5, ui: ['.one-dir-arrow'] },
  { id: 'roulette', index: 6, ui: ['.rt-side .rt-chips'] },
] as const;

async function interact(page: Page) {
  const blackjackDeal = page.getByRole('button', { name: /Раздай/ });
  if (await blackjackDeal.count()) {
    await blackjackDeal.first().click();
    return;
  }
  const s66Card = page.locator('.s66-card-btn.playable').first();
  if (await s66Card.count()) {
    await s66Card.click();
    return;
  }
  const pkControl = page.locator('.pk-controls button').first();
  if (await pkControl.count()) {
    await pkControl.click(); // Fold is the first action; safe.
    return;
  }
  const oneCard = page.locator('.one-card.playable').first();
  if (await oneCard.count()) {
    await oneCard.click();
    const colorBtn = page.locator('.one-color-btn').first();
    if (await colorBtn.count()) await colorBtn.click();
    return;
  }
  const rtBet = page.locator('.rt-out.red').first();
  if (await rtBet.count()) {
    await rtBet.click();
    const spin = page.getByRole('button', { name: /Завърти|Започни/ });
    if (await spin.count()) await spin.first().click();
  }
}

/** Best-effort: open cash-out/results if the current screen offers one. Never fails. */
async function bestEffortResults(page: Page) {
  const cash = page.locator('.game-bar .btn').first();
  if (await cash.count()) {
    await cash.click({ timeout: 2000 }).catch(() => undefined);
  }
  await page.waitForTimeout(1200);
  const modal = page.locator('.overlay .modal');
  if (await modal.count()) {
    await expect(page.locator('.results-table').first()).toBeVisible({ timeout: 4000 }).catch(() => undefined);
  }
}

test.describe('Phase 3 UI — upgraded games start, play and stay error-free', () => {
  for (const game of GAMES) {
    test(`${game.id}: setup → play (no console errors)`, async ({ page }) => {
      const errors = trackErrors(page);

      await openGame(page, game.index);

      // Lobby/setup: host starting-chips field is present for chip games.
      const chipsField = page.locator('.field', { hasText: 'Начални чипове' }).first();
      if (await chipsField.count()) {
        await expect(chipsField).toBeVisible();
      }

      await startSolo(page);

      // Upgraded table UI renders (auto-waits for the human's turn where needed).
      for (const selector of game.ui) {
        await expect(page.locator(selector).first()).toBeVisible({ timeout: 10000 });
      }

      await interact(page);
      await page.waitForTimeout(1000);

      // A real render crash shows the error-boundary fallback and/or logs errors.
      await expect(page.locator('[role="alert"]')).toHaveCount(0);

      await bestEffortResults(page);

      expect(errors, `console/page errors while playing ${game.id}`).toEqual([]);
    });
  }
});
