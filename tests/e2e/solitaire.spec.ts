import { test, expect, type Page } from '@playwright/test';

/**
 * Solitaire E2E. Deterministic deals are seeded into localStorage (v2 schema)
 * so the tests can drive real pointer input: drag offsets, click auto-move,
 * draw-3 waste fan, hint, undo, recycle, options, reload persistence,
 * auto-complete, and a scripted game to a win with the canvas cascade.
 */

type Suit = 's' | 'h' | 'd' | 'c';
interface CardJson {
  id: string;
  r: number; // 1 = Ace … 13 = King
  s: Suit;
  faceUp: boolean;
}
interface SolJson {
  stock: CardJson[];
  waste: CardJson[];
  foundations: CardJson[][];
  tableau: CardJson[][];
  passes: number;
}
interface GameJson {
  state: SolJson;
  deck: { r: number; s: Suit }[];
  moves: number;
  elapsedMs: number;
  score: number;
  drawMode: 1 | 3;
  scoring: 'none' | 'standard' | 'vegas';
}
interface PrefsJson {
  drawMode: 1 | 3;
  clickMode: 'single' | 'double' | 'off';
  scoring: 'none' | 'standard' | 'vegas';
  solvable: boolean;
  showTimer: boolean;
}

const GAME_KEY = 'cointable.solitaire.game.v2';
const STATS_KEY = 'cointable.solitaire.stats.v1';
const PREFS_KEY = 'cointable.solitaire.prefs.v2';

const c = (r: number, s: Suit, faceUp = true): CardJson => ({ id: `${s}${r}`, r, s, faceUp });

const fullDeck = (): { r: number; s: Suit }[] => {
  const out: { r: number; s: Suit }[] = [];
  for (const s of ['s', 'h', 'd', 'c'] as Suit[]) for (let r = 1; r <= 13; r++) out.push({ r, s });
  return out;
};

/** Seeded xorshift so "fixed seed" deals are reproducible. */
function seededRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0xffffffff;
  };
}

/** Fixed-seed shuffled deck (52 unique cards). */
function seededDeck(seed: number): { r: number; s: Suit }[] {
  const rng = seededRng(seed);
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** K at the bottom → A on top, all face up. */
const ladder = (suit: Suit): CardJson[] =>
  Array.from({ length: 13 }, (_, i) => c(13 - i, suit, true));

function blankState(partial: Partial<SolJson> = {}): SolJson {
  return {
    stock: [],
    waste: [],
    foundations: [[], [], [], []],
    tableau: [[], [], [], [], [], [], []],
    passes: 0,
    ...partial,
  };
}

async function seed(
  page: Page,
  state: SolJson,
  extra: Partial<GameJson> = {},
  prefs?: Partial<PrefsJson>,
  stats?: { played: number; won: number; bestTimeMs: number | null; bestMoves: number | null },
) {
  await page.evaluate(
    ({ gameKey, statsKey, prefsKey, stateJson, extraJson, prefsJson, statsJson }) => {
      window.localStorage.clear();
      window.localStorage.setItem(gameKey, JSON.stringify({ ...extraJson, state: stateJson }));
      window.localStorage.setItem(
        statsKey,
        JSON.stringify(statsJson ?? { played: 1, won: 0, bestTimeMs: null, bestMoves: null }),
      );
      if (prefsJson) {
        window.localStorage.setItem(prefsKey, JSON.stringify({ ...prefsJson }));
      }
    },
    {
      gameKey: GAME_KEY,
      statsKey: STATS_KEY,
      prefsKey: PREFS_KEY,
      stateJson: state,
      extraJson: {
        deck: seededDeck(1234),
        moves: 0,
        elapsedMs: 0,
        score: 0,
        drawMode: 1,
        scoring: 'none',
        ...extra,
      },
      prefsJson: prefs
        ? { drawMode: 1, clickMode: 'single', scoring: 'none', solvable: false, showTimer: true, ...prefs }
        : null,
      statsJson: stats,
    },
  );
}

async function openSolitaire(page: Page) {
  await page.goto('/');
  await page.locator('.game-card').nth(4).click();
  await page.locator('.btn.primary.lg.block').click();
  await expect(page.locator('.sol-stage')).toBeVisible();
  // Let the screen-in animation (translateY 8px) finish so measurements are stable.
  await page.waitForTimeout(450);
}

async function movesShown(page: Page): Promise<number> {
  return Number(await page.locator('.sol-status strong').first().innerText());
}

async function frames(page: Page, count = 2) {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let left = n;
        const step = () => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}

test.describe('Solitaire', () => {
  test('DRAG TEST: dragged card keeps the cursor offset, valid drop moves it, invalid drop snaps back', async ({ page }) => {
    await page.goto('/');
    await seed(
      page,
      blankState({
        stock: [c(2, 'c', false), c(3, 'c', false)],
        tableau: [[c(8, 'h')], [c(9, 's')], [c(5, 'c')], [], [], [], []],
      }),
    );
    await openSolitaire(page);

    const col0 = page.locator('.sol-pile').nth(0);
    const col1 = page.locator('.sol-pile').nth(1);
    const col2 = page.locator('.sol-pile').nth(2);

    // Press on the card at a known offset from its top-left corner.
    const box = (await col0.locator('.sol-card.up').boundingBox())!;
    const grabDx = box.width * 0.3;
    const grabDy = box.height * 0.25;
    const sx = box.x + grabDx;
    const sy = box.y + grabDy;

    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 14, sy - 10, { steps: 3 });

    await expect(page.locator('.sol-drag-layer')).toBeVisible();
    // Originals are hidden while dragging and valid targets are highlighted.
    await expect(col0.locator('.sol-tile.is-dragging')).toHaveCount(1);
    await expect(col1).toHaveClass(/can-drop/);
    await expect(col2).not.toHaveClass(/can-drop/);

    // During the drag the card must stay exactly under the same cursor spot.
    const points: [number, number][] = [
      [sx + 60, sy - 45],
      [sx + 150, sy + 80],
      [sx + 230, sy + 20],
      [sx - 30, sy + 110],
    ];
    for (const [x, y] of points) {
      await page.mouse.move(x, y, { steps: 4 });
      await frames(page, 2);
      const layer = (await page.locator('.sol-drag-layer').boundingBox())!;
      expect(Math.abs(layer.x - (x - grabDx)), `x offset at (${x},${y})`).toBeLessThanOrEqual(2);
      expect(Math.abs(layer.y - (y - grabDy)), `y offset at (${x},${y})`).toBeLessThanOrEqual(2);
    }

    // Drop on an invalid column: the card snaps back to its origin, nothing moves.
    const b2 = (await col2.boundingBox())!;
    await page.mouse.move(b2.x + b2.width / 2, b2.y + 20, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.sol-drag-layer')).toHaveCount(0);
    await expect(col0.locator('.sol-card.up')).toHaveCount(1);
    await expect(col0.locator('.sol-tile.is-dragging')).toHaveCount(0);
    await expect(col1.locator('.sol-card.up')).toHaveCount(1);
    expect(await movesShown(page)).toBe(0);

    // Now drag the same card onto the valid target (column 1) and release.
    const again = (await col0.locator('.sol-card.up').boundingBox())!;
    await page.mouse.move(again.x + grabDx, again.y + grabDy);
    await page.mouse.down();
    const b1 = (await col1.boundingBox())!;
    await page.mouse.move(b1.x + b1.width / 2, b1.y + 30, { steps: 8 });
    await page.mouse.up();
    await expect(col1.locator('.sol-card.up')).toHaveCount(2);
    await expect(col0.locator('.sol-card.up')).toHaveCount(0);
    expect(await movesShown(page)).toBe(1);
    await expect(page.locator('.sol-drag-layer')).toHaveCount(0);
  });

  test('drags a stack keeping the original spacing and flips the exposed card', async ({ page }) => {
    await page.goto('/');
    await seed(
      page,
      blankState({
        tableau: [[c(4, 'c', false), c(6, 'h'), c(5, 's')], [c(7, 's')], [], [], [], [], []],
      }),
    );
    await openSolitaire(page);

    const col0 = page.locator('.sol-pile').nth(0);
    const col1 = page.locator('.sol-pile').nth(1);
    const tiles = col0.locator('.sol-tile');
    const r6 = (await tiles.nth(1).boundingBox())!;
    const r5 = (await tiles.nth(2).boundingBox())!;
    const originalSpacing = r5.y - r6.y;
    expect(originalSpacing).toBeGreaterThan(0);

    // Grab the visible top strip of the 6♥ card (not covered by the 5♠ card).
    const gx = r6.x + r6.width / 2;
    const gy = r6.y + r6.height * 0.08;
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + 30, gy - 20, { steps: 4 });

    await expect(page.locator('.sol-drag-layer')).toBeVisible();
    await expect(page.locator('.sol-drag-layer .sol-drag-card')).toHaveCount(2);
    await expect(col0.locator('.sol-tile.is-dragging')).toHaveCount(2);
    const first = (await page.locator('.sol-drag-layer .sol-drag-card').nth(0).boundingBox())!;
    const second = (await page.locator('.sol-drag-layer .sol-drag-card').nth(1).boundingBox())!;
    expect(Math.abs(second.y - first.y - originalSpacing)).toBeLessThanOrEqual(1.5);

    const b1 = (await col1.boundingBox())!;
    await page.mouse.move(b1.x + b1.width / 2, b1.y + 40, { steps: 8 });
    await page.mouse.up();

    await expect(col1.locator('.sol-card.up')).toHaveCount(3);
    await expect(col0.locator('.sol-card.up')).toHaveCount(1); // 4♣ flipped face up
    await expect(col0.locator('.sol-card.down')).toHaveCount(0);
    await expect(col1.locator('.sol-tile').nth(1)).toContainText('6');
  });

  test('single-click auto-move: waste → foundation, tableau → tableau, shake when stuck, double-click mode', async ({ page }) => {
    await page.goto('/');
    await seed(
      page,
      blankState({
        stock: [c(2, 'c', false), c(3, 'c', false)],
        waste: [c(1, 'd')], // A♦
        tableau: [[c(8, 'd')], [c(9, 's')], [c(5, 'c')], [c(2, 'd')], [], [], []],
      }),
    );
    await openSolitaire(page);

    const foundations = page.locator('.sol-foundation');
    const col0 = page.locator('.sol-pile').nth(0);
    const col1 = page.locator('.sol-pile').nth(1);
    const col2 = page.locator('.sol-pile').nth(2);
    const col3 = page.locator('.sol-pile').nth(3);

    // 1. Click the waste top card: A♦ goes to the first empty foundation.
    await page.locator('.sol-waste .sol-tile.is-top .sol-card').click();
    await expect(foundations.nth(0).locator('.sol-card.up')).toHaveCount(1);
    await expect(foundations.nth(0)).toContainText('A');
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(0);
    expect(await movesShown(page)).toBe(1);

    // 2. Click the 8♦ in column 0: it fits on the 9♠ in column 1.
    await col0.locator('.sol-card.up').click();
    await expect(col1.locator('.sol-card.up')).toHaveCount(2);
    await expect(col0.locator('.sol-card')).toHaveCount(0);
    expect(await movesShown(page)).toBe(2);

    // 3. Click the 5♣ in column 2: no legal destination → shake, nothing moves.
    await col2.locator('.sol-card.up').click();
    await expect(col2.locator('.sol-card.is-shaking')).toHaveCount(1);
    await expect(col2.locator('.sol-card.up')).toHaveCount(1);
    expect(await movesShown(page)).toBe(2);
    await expect(col2.locator('.sol-card.is-shaking')).toHaveCount(0, { timeout: 2000 });

    // 4. Switch to double-click mode: a single click does nothing, a double click moves the 2♦ to the foundation.
    await page.getByRole('button', { name: 'Опции' }).click();
    await expect(page.locator('[role="dialog"]')).toBeVisible();
    await page.getByRole('button', { name: 'Двойно' }).click();
    await page.getByRole('button', { name: 'Добре' }).click();
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);

    await col3.locator('.sol-card.up').click();
    await expect(col3.locator('.sol-card.up')).toHaveCount(1);
    expect(await movesShown(page)).toBe(2);
    await col3.locator('.sol-card.up').dblclick();
    await expect(col3.locator('.sol-card')).toHaveCount(0);
    await expect(foundations.nth(0).locator('.sol-card.up')).toHaveCount(1);
    await expect(foundations.nth(0)).toContainText('2'); // 2♦ is now the top of the foundation
  });

  test('hint highlights card and destination, undo (button + Ctrl+Z) reverts, recycling the waste counts a pass', async ({ page }) => {
    await page.goto('/');
    await seed(
      page,
      blankState({
        waste: [c(2, 'h'), c(3, 'h')],
        tableau: [[c(9, 'c', false), c(8, 'd')], [c(9, 's')], [c(5, 'c')], [], [], [], []],
      }),
    );
    await openSolitaire(page);

    const col0 = page.locator('.sol-pile').nth(0);
    const col1 = page.locator('.sol-pile').nth(1);

    // Hint suggests moving 8♦ onto 9♠.
    await page.getByRole('button', { name: 'Съвет' }).click();
    await expect(col0.locator('.sol-card.is-hint')).toHaveCount(1);
    await expect(col1).toHaveClass(/is-hint-target/);

    // Perform the hinted move with a click; the hidden 9♣ flips face up.
    await col0.locator('.sol-card.up').click();
    await expect(col1.locator('.sol-card.up')).toHaveCount(2);
    await expect(col0.locator('.sol-card.up')).toHaveCount(1);
    await expect(col0.locator('.sol-card.down')).toHaveCount(0);
    await expect(col0).toContainText('9');
    expect(await movesShown(page)).toBe(1);

    // Undo with Ctrl+Z.
    await page.keyboard.press('Control+z');
    await expect(col1.locator('.sol-card.up')).toHaveCount(1);
    await expect(col0.locator('.sol-card.up')).toHaveCount(1);
    await expect(col0.locator('.sol-card.down')).toHaveCount(1);
    await expect(col0).toContainText('8');
    expect(await movesShown(page)).toBe(0);

    // Undo button is disabled with no history, enabled after a move.
    await expect(page.getByRole('button', { name: 'Отмени' })).toBeDisabled();
    await col0.locator('.sol-card.up').click();
    await expect(col1.locator('.sol-card.up')).toHaveCount(2);
    await page.getByRole('button', { name: 'Отмени' }).click();
    await expect(col1.locator('.sol-card.up')).toHaveCount(1);

    // Recycle: the stock is empty → clicking it turns the waste back into the stock.
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(2);
    await page.locator('.sol-slot.stock').click();
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(0);
    await expect(page.locator('.sol-pass-badge')).toHaveText('1');
    await expect(page.locator('.sol-slot.stock .sol-card.down')).toHaveCount(1);
    // Drawing again takes a card from the recycled stock.
    await page.locator('.sol-slot.stock').click();
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(1);
  });

  test('draw-3: exactly three cards in the waste fan, only the top card is interactive', async ({ page }) => {
    await page.goto('/');
    await seed(
      page,
      blankState({
        stock: [c(2, 'c', false), c(3, 'c', false), c(4, 'c', false), c(5, 'c', false), c(6, 'c', false), c(7, 'c', false)],
        tableau: [[c(8, 'h')], [c(9, 's')], [c(5, 'h')], [], [], [], []],
      }),
      { drawMode: 3 },
      { drawMode: 3 },
    );
    await openSolitaire(page);
    await expect(page.locator('.sol-status')).toContainText('3 карти');

    await page.locator('.sol-slot.stock').click();
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(3);
    await expect(page.locator('.sol-waste .sol-tile.is-top')).toHaveCount(1);
    await expect(page.locator('.sol-waste .sol-card.is-interactive')).toHaveCount(1);
    await expect(page.locator('.sol-waste .sol-tile.is-top .sol-card')).toContainText('5'); // 7♣, 6♣, 5♣ drawn

    const pointerEvents = await page.evaluate(() =>
      [...document.querySelectorAll('.sol-waste .sol-tile')].map((el) => getComputedStyle(el).pointerEvents),
    );
    expect(pointerEvents).toEqual(['none', 'none', 'auto']);

    // The fan always shows the latest three cards.
    await page.locator('.sol-slot.stock').click();
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(3);
    await expect(page.locator('.sol-waste .sol-tile.is-top .sol-card')).toContainText('2'); // 4♣, 3♣, 2♣
    // Clicking a non-top fan position does nothing.
    const topBox = (await page.locator('.sol-waste .sol-tile.is-top').boundingBox())!;
    const layerCountBefore = await page.locator('.sol-waste .sol-tile').count();
    await page.mouse.click(topBox.x + 4, topBox.y + 6);
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(layerCountBefore);
  });

  test('scripted game to a win (fixed seed): canvas cascade, results card, zero console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/');
    await seed(
      page,
      blankState({
        tableau: [ladder('s'), ladder('h'), ladder('d'), ladder('c'), [], [], []],
      }),
    );
    await openSolitaire(page);
    expect(await movesShown(page)).toBe(0);

    // Watch for the transient cascade canvas from the moment the game starts,
    // so slow click loops can never miss its ~3.5s window.
    await page.evaluate(() => {
      const w = window as unknown as { __sawCascade?: boolean };
      w.__sawCascade = false;
      const id = window.setInterval(() => {
        if (document.querySelector('canvas.sol-cascade')) {
          w.__sawCascade = true;
          window.clearInterval(id);
        }
      }, 40);
    });

    // Click the top card of each suit column 13 times: A → K to the foundations.
    for (let col = 0; col < 4; col++) {
      const pile = page.locator('.sol-pile').nth(col);
      for (let step = 0; step < 13; step++) {
        const before = await pile.locator('.sol-card.up').count();
        expect(before).toBe(13 - step);
        await pile.locator('.sol-tile:last-child .sol-card').click();
        await expect(pile.locator('.sol-card.up')).toHaveCount(before - 1);
      }
    }
    expect(await movesShown(page)).toBe(52);

    // Then the results card appears after the cascade with time, moves and buttons.
    await expect(page.locator('.overlay')).toBeVisible({ timeout: 15000 });
    // The classic cascade launched the cards on a canvas overlay at some point.
    expect(await page.evaluate(() => (window as unknown as { __sawCascade?: boolean }).__sawCascade)).toBe(true);
    const modal = page.locator('.overlay .modal');
    const text = (await modal.innerText()).replace(/\s+/g, ' ');
    expect(text).toContain('Победа!');
    expect(text).toContain('Време');
    expect(text).toContain('Ходове');
    await expect(page.getByRole('button', { name: 'Нова игра' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Играй пак' })).toBeVisible();
    await expect(page.locator('canvas.sol-cascade')).toHaveCount(0);

    // Stats saved, finished game cleared.
    const stored = await page.evaluate(
      ({ gameKey, statsKey }) => ({
        game: window.localStorage.getItem(gameKey),
        stats: JSON.parse(window.localStorage.getItem(statsKey) ?? 'null'),
      }),
      { gameKey: GAME_KEY, statsKey: STATS_KEY },
    );
    expect(stored.game).toBeNull();
    expect(stored.stats.won).toBe(1);
    expect(stored.stats.bestMoves).toBe(52);
    expect(stored.stats.bestTimeMs).toBeGreaterThan(0);

    // "New game" deals a fresh layout and closes the results card.
    await page.getByRole('button', { name: 'Нова игра' }).click();
    await expect(page.locator('.overlay')).toHaveCount(0);
    await expect(page.locator('.sol-pile .sol-card')).toHaveCount(28);
    await expect(page.locator('.sol-pile .sol-card.up')).toHaveCount(7);

    expect(errors).toEqual([]);
  });

  test('options, persistence across reload, and new deal', async ({ page }) => {
    await page.goto('/');
    await seed(
      page,
      blankState({
        stock: [c(2, 'c', false), c(3, 'c', false)],
        tableau: [[c(8, 'h')], [c(9, 's')], [c(5, 'c')], [], [], [], []],
      }),
      { scoring: 'standard' },
      { scoring: 'standard' },
    );
    await openSolitaire(page);

    const status = page.locator('.sol-status');
    await expect(status).toContainText('Точки');
    expect(await page.locator('.sol-status strong').count()).toBe(3); // moves, timer, score

    // Draw once so there is state to persist.
    await page.locator('.sol-slot.stock').click();
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(1);
    expect(await movesShown(page)).toBe(1);
    await page.waitForTimeout(300); // debounce save

    // Reload: the game is resumed and not counted as a new played game.
    await page.reload();
    await page.locator('.game-card').nth(4).click();
    await page.locator('.btn.primary.lg.block').click();
    await expect(page.locator('.sol-stage')).toBeVisible();
    expect(await movesShown(page)).toBe(1);
    await expect(page.locator('.sol-waste .sol-tile')).toHaveCount(1);
    const stats = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? 'null'), STATS_KEY);
    expect(stats.played).toBe(1);

    // Options: draw 3 (restarts the deal), timer off, always-solvable toggle.
    await page.getByRole('button', { name: 'Опции' }).click();
    await expect(page.locator('[role="dialog"]')).toBeVisible();
    await page.getByRole('button', { name: '3 карти' }).click();
    await page.locator('.settings-row', { hasText: 'Таймер' }).locator('.pill').click();
    await page.locator('.settings-row', { hasText: 'Винаги решим' }).locator('.pill').click();
    await expect(
      page.locator('.settings-row', { hasText: 'Винаги решим' }).locator('.pill'),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Добре' }).click();
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);

    await expect(status).toContainText('3 карти');
    await expect(page.locator('.sol-status strong')).toHaveCount(2); // timer hidden: moves + score
    expect(await movesShown(page)).toBe(0);
    await expect(page.locator('.sol-pile .sol-card')).toHaveCount(28);

    // New deal: fresh 28-card tableau, 7 face-up top cards, score reset.
    await page.getByRole('button', { name: 'Ново' }).click();
    await expect(page.locator('.sol-pile .sol-card')).toHaveCount(28);
    await expect(page.locator('.sol-pile .sol-card.up')).toHaveCount(7);
    expect(await movesShown(page)).toBe(0);
  });

  test('auto-complete button finishes a fully revealed layout', async ({ page }) => {
    await page.goto('/');
    await seed(
      page,
      blankState({
        tableau: [ladder('s'), ladder('h'), ladder('d'), ladder('c'), [], [], []],
      }),
    );
    await openSolitaire(page);

    const auto = page.getByRole('button', { name: 'Авто' });
    await expect(auto).toBeEnabled();
    await auto.click();
    await expect(page.locator('.overlay')).toBeVisible({ timeout: 20000 });
    const text = (await page.locator('.overlay .modal').innerText()).replace(/\s+/g, ' ');
    expect(text).toContain('Победа!');
  });
});
