import { test, expect, type Page } from '@playwright/test';

/**
 * Ludo rework e2e: start a solo game, roll by mouse click and by Space, move a
 * token, and fail on any console/page error.
 *
 * Dice are normally random (crypto); for the click-and-move test we stub the
 * platform RNG via an init script so the first roll is deterministically a 6,
 * which makes all four yard tokens legal and lets us perform a real move.
 * Movement/capture/home rules themselves are covered by the Vitest suite.
 */

const LUDO_CARD_INDEX = 9; // home grid order: ..., tetris(8), ludo(9)

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/** Force secureDie() to return 6 (rejection sampling accepts byte 5 -> 5%6+1 = 6). */
async function stubDieSix(page: Page) {
  await page.addInitScript(() => {
    const cryptoObj = window.crypto;
    const original = cryptoObj.getRandomValues.bind(cryptoObj);
    Object.defineProperty(cryptoObj, 'getRandomValues', {
      configurable: true,
      writable: true,
      value(arr: Uint8Array) {
        if (arr && arr.length === 1) {
          arr[0] = 5;
          return arr;
        }
        return original(arr);
      },
    });
  });
}

async function startSoloLudo(page: Page) {
  await page.goto('/');
  await expect(page.locator('.game-card')).toHaveCount(10);
  await page.locator('.game-card').nth(LUDO_CARD_INDEX).click();
  await expect(page.locator('.btn.primary.lg.block')).toBeVisible();
  await page.locator('.btn.primary.lg.block').click();
  await expect(page.locator('.ludo-board')).toBeVisible();
}

test.describe('Ludo solo flow', () => {
  test('click roll (6), move a token, no console errors', async ({ page }) => {
    const errors = trackErrors(page);
    await stubDieSix(page);
    await startSoloLudo(page);

    const roll = page.getByRole('button', { name: /Хвърли зара|Roll the dice/i }).first();
    await expect(roll).toBeVisible();
    await roll.click();

    // A 6 leaves every yard token legal; the view pulses/outlines them.
    const movable = page.locator('.ludo-piece.movable').first();
    await expect(movable).toBeVisible({ timeout: 8000 });
    await movable.click();

    // The chosen token leaves the yard; no error boundary / console error.
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    expect(errors, `console/page errors: ${errors.join(' | ')}`).toEqual([]);
  });

  test('Space key rolls the dice, no console errors', async ({ page }) => {
    const errors = trackErrors(page);
    await stubDieSix(page);
    await startSoloLudo(page);

    // Move focus off the (unmounted) start button onto the page body so the
    // global Space handler rolls rather than a focused control.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Space');

    // Space triggered a real roll: phase moves and a legal token appears.
    await expect(page.locator('.ludo-piece.movable').first()).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    expect(errors, `console/page errors: ${errors.join(' | ')}`).toEqual([]);
  });
});
