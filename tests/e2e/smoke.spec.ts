import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Phase 0 smoke pass: open every game from the home screen, capture the setup
 * and game screens at the project's viewport (1280 desktop / 390 mobile), make
 * a light interaction, and fail on any console error or unhandled exception.
 */

interface GameSpec {
  id: string;
  index: number;
  /** A light, safe interaction after the game has started. */
  interact: (page: Page) => Promise<void>;
}

async function shot(page: Page, name: string) {
  const project = test.info().project.name;
  const dir = path.join('tests', 'e2e', 'screenshots', project);
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

async function openGame(page: Page, index: number) {
  await page.goto('/');
  await expect(page.locator('.game-card')).toHaveCount(10);
  await page.locator('.game-card').nth(index).click();
  await expect(page.locator('.btn.primary.lg.block')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // Fresh localStorage (wallet, prefs) on every page load in the smoke pass.
  await page.addInitScript(() => {
    try {
      window.localStorage.clear();
    } catch {
      /* ignore */
    }
  });
});

async function startGame(page: Page) {
  await page.locator('.btn.primary.lg.block').click();
  await page.waitForTimeout(900);
}

const GAMES: GameSpec[] = [
  {
    id: 'blackjack',
    index: 0,
    interact: async (page) => {
      await page.getByRole('button', { name: /Раздай/ }).click();
      await page.waitForTimeout(900);
    },
  },
  {
    id: 'sixtysix',
    index: 1,
    interact: async (page) => {
      const card = page.locator('.s66-card-btn.playable').first();
      if (await card.count()) {
        await card.click();
        await page.waitForTimeout(900);
      }
    },
  },
  {
    id: 'poker',
    index: 2,
    interact: async (page) => {
      await page.waitForTimeout(600);
      const call = page.locator('.pk-controls button').first();
      if (await call.count()) await call.click();
      await page.waitForTimeout(600);
    },
  },
  {
    id: 'curling',
    index: 3,
    interact: async (page) => {
      const box = await page.locator('.curl-canvas').boundingBox();
      if (!box) return;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.93);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.2, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(500);
    },
  },
  {
    id: 'solitaire',
    index: 4,
    interact: async (page) => {
      // Draw from the stock, click a face-up card (auto-move), and try one drag.
      await page.locator('.sol-slot.stock').click();
      await page.locator('.sol-slot.stock').click();
      const top = page.locator('.sol-pile .sol-card.up').first();
      if ((await top.count()) > 0) {
        await top.click({ force: true, timeout: 2000 }).catch(() => undefined);
      }
      const from = page.locator('.sol-pile').nth(0).locator('.sol-card.up').last();
      const to = page.locator('.sol-pile').nth(1);
      if ((await from.count()) && (await to.count())) {
        const a = await from.boundingBox().catch(() => null);
        const b = await to.boundingBox().catch(() => null);
        if (a && b) {
          await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
          await page.mouse.down();
          await page.mouse.move(b.x + b.width / 2, b.y + Math.min(30, b.height / 2), { steps: 8 });
          await page.mouse.up();
        }
      }
      await page.waitForTimeout(500);
    },
  },
  {
    id: 'one',
    index: 5,
    interact: async (page) => {
      const card = page.locator('.one-card.playable').first();
      if (await card.count()) {
        await card.click();
        await page.waitForTimeout(300);
        const color = page.locator('.one-color-btn').first();
        if (await color.count()) await color.click();
        await page.waitForTimeout(900);
      }
    },
  },
  {
    id: 'roulette',
    index: 6,
    interact: async (page) => {
      await page.locator('.rt-cell.red').first().click();
      await page.getByRole('button', { name: 'Завърти' }).click();
      await page.waitForTimeout(800);
    },
  },
  {
    id: 'fishing',
    index: 7,
    interact: async (page) => {
      await page.getByRole('button', { name: 'Хвърли въдицата' }).click();
      await page.waitForTimeout(400);
      await page.getByRole('button', { name: 'Застопори силата' }).click();
      await page.waitForTimeout(400);
    },
  },
  {
    id: 'tetris',
    index: 8,
    interact: async (page) => {
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Space');
      await page.waitForTimeout(500);
    },
  },
  {
    id: 'ludo',
    index: 9,
    interact: async (page) => {
      await page.getByRole('button', { name: 'Хвърли зара' }).click();
      await page.waitForTimeout(500);
      const piece = page.locator('.ludo-piece.movable').first();
      if (await piece.count()) {
        await piece.click();
        await page.waitForTimeout(700);
      }
    },
  },
];

test('home screen renders all ten games', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.locator('.game-card')).toHaveCount(10);
  await shot(page, 'home');
  expect(errors, 'console/page errors on the home screen').toEqual([]);
});

for (const game of GAMES) {
  test(`${game.id}: setup → play → interact (no console errors)`, async ({ page }) => {
    const errors = trackErrors(page);

    await openGame(page, game.index);
    await shot(page, `${game.id}-setup`);

    await startGame(page);
    await expect(page.locator('main')).toBeVisible();
    await shot(page, `${game.id}-game`);

    await game.interact(page);
    await shot(page, `${game.id}-played`);

    expect(errors, `console/page errors while playing ${game.id}`).toEqual([]);
  });
}
