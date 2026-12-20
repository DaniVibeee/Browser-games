import { test, expect, type Page } from '@playwright/test';

/**
 * Start-every-game solo pass: open each game from the home screen, go through
 * setup with defaults, start solo vs bots, let the first bot/effect cycle run,
 * and fail on ANY console error, unhandled exception, or error-boundary
 * fallback. This isolates "starting a game crashes the screen" regressions
 * (e.g. a reducer returning undefined into actor()).
 */

const GAME_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      window.localStorage.clear();
    } catch {
      /* ignore */
    }
  });
});

for (const index of GAME_INDICES) {
  test(`start game #${index} solo without console errors`, async ({ page }) => {
    const errors = trackErrors(page);

    await page.goto('/');
    await expect(page.locator('.game-card')).toHaveCount(10);
    await page.locator('.game-card').nth(index).click();
    await expect(page.locator('.btn.primary.lg.block')).toBeVisible();
    await page.locator('.btn.primary.lg.block').click();

    await expect(page.locator('main')).toBeVisible();
    // Let initial deal + first bot timer/effects run.
    await page.waitForTimeout(1800);

    // Error boundary fallback must never appear on a clean start.
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    expect(errors, `console/page errors while starting game #${index}`).toEqual([]);
  });
}
