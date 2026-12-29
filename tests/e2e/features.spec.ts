import { test, expect, type Page } from '@playwright/test';

/**
 * Completeness pass: exercises the features added after the original Phase 3
 * (Blackjack bet tray + stats, Roulette racetrack/call bets/favourites/rebet,
 * 66 match scoreboard + settings, One house-rule toggles, Poker four-colour
 * deck + sit-out + emotes, Ludo pip dice/arrows) and fails on console errors.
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

/**
 * Deterministic PRNG so shuffled cards are repeatable in UI tests. Sound is
 * turned off in prefs because the WebAudio noise synth draws from Math.random
 * when a sound plays, which would shift the sequence.
 */
async function seedRandom(page: Page, seed = 123456789) {
  await page.addInitScript((initial) => {
    try {
      localStorage.setItem(
        'cointable.prefs.v1',
        JSON.stringify({ motion: 'full', sound: false, volume: 0, das: 133, arr: 28 }),
      );
    } catch {
      /* ignore */
    }
    let s = initial >>> 0;
    Math.random = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }, seed);
}

test.describe('Completeness pass — new features', () => {
  test('blackjack: chip tray (add, undo, double, clear), deal and stats strip', async ({ page }) => {
    const errors = trackErrors(page);
    await openGame(page, 0);
    await startSolo(page);

    const dealButton = (amount: number) =>
      page.getByRole('button', { name: new RegExp(`(Раздай|Deal) · ${amount}(\\D|$)`) });

    // Default staged bet is the table minimum (10).
    await expect(dealButton(10)).toBeVisible();
    await page.locator('button.bj-chip').filter({ hasText: /^25$/ }).click();
    await expect(dealButton(25)).toBeVisible();
    await page.locator('button.bj-chip').filter({ hasText: /^50$/ }).click();
    await expect(dealButton(75)).toBeVisible();
    // Undo removes the last chip (50) -> 25.
    await page.getByRole('button', { name: /^(Отмени|Undo)$/ }).click();
    await expect(dealButton(25)).toBeVisible();
    // Double bet doubles the staged total -> 50.
    await page.getByRole('button', { name: /^(Удвои залога|Double bet)$/ }).click();
    await expect(dealButton(50)).toBeVisible();
    // Clear goes back to the default minimum.
    await page.getByRole('button', { name: /^(Изчисти|Clear)$/ }).click();
    await expect(dealButton(10)).toBeVisible();

    // Deal commits the staged bet and the round starts.
    await dealButton(10).click();
    await expect(page.locator('.bj-seat-foot .tag').first()).toContainText('10');
    await expect(page.locator('.bj-stats')).toBeVisible();
    await expect(page.locator('.bj-stats')).toContainText(/Рундове|Rounds/);
    // Strategy hint is toggleable.
    const strategy = page.locator('.bj-toolbar button').first();
    await expect(strategy).toHaveAttribute('aria-pressed', 'true');
    await strategy.click();
    await expect(strategy).toHaveAttribute('aria-pressed', 'false');
    await strategy.click();

    expect(errors).toEqual([]);
  });

  test('blackjack: action bar offers Hit / Stand / Double / Split with keyboard hints', async ({ page }) => {
    const errors = trackErrors(page);
    await openGame(page, 0);
    await startSolo(page);
    // Deal with an 8-deck shoe so a natural blackjack (which skips the action bar) is rare;
    // if the first round settles instantly, deal the next one.
    for (let round = 0; round < 4; round++) {
      const deal = page.getByRole('button', { name: /(Раздай|Deal) · 10/ });
      if (await deal.isVisible().catch(() => false)) await deal.click();
      if (await page.locator('.bj-actions').isVisible().catch(() => false)) break;
      const next = page.getByRole('button', { name: /(Следващ рунд|Next round)/ });
      if (await next.isVisible().catch(() => false)) await next.click();
    }
    await expect(page.locator('.bj-actions')).toBeVisible({ timeout: 10_000 });
    const split = page.getByRole('button', { name: /^(Раздели|Split)/ });
    await expect(split).toBeVisible();
    // Split is enabled only for a pair, but the control (and its P shortcut) is always offered.
    const hints = page.locator('.bj-actions kbd');
    await expect(hints).toHaveText(['H', 'S', 'D', 'P']);
    await expect(page.locator('.bj-keys')).toContainText(/H.*S.*D.*P/);
    // Stand ends our turn and the hand settles (or the dealer plays).
    await page.locator('.bj-actions .bj-act-stand').click();
    await expect(page.locator('.bj-stats')).toContainText(/Рундове|Rounds/);
    expect(errors).toEqual([]);
  });

  test('roulette: call bets, racetrack neighbours, favourites and rebet', async ({ page }) => {
    const errors = trackErrors(page);
    await openGame(page, 6);
    await startSolo(page);

    // Racetrack strip has all 37 pockets in wheel order.
    await expect(page.locator('.rt-track-num')).toHaveCount(37);
    await expect(page.locator('.rt-call')).toHaveCount(3);
    await expect(page.locator('.rt-chips strong')).toHaveText('1,000');

    // Voisins du Zéro with the default 5 chip = 9 × 5 = 45 chips.
    const voisins = page.locator('.rt-call').filter({ hasText: /Voisins du Zéro/ });
    await voisins.click();
    await expect(voisins).toHaveClass(/has-bet/);
    await expect(page.locator('.rt-chips strong')).toHaveText('955');

    // Neighbour bet on 17: 5 straight chips × 5 = 25 chips.
    const pocket17 = page.locator('.rt-track-num[aria-label$=" 17"]');
    await pocket17.click();
    await expect(pocket17).toHaveClass(/has-bet/);
    await expect(page.locator('.rt-track-num.has-bet')).toHaveCount(1);
    await expect(page.locator('.rt-chips strong')).toHaveText('930');

    // Save the layout as a favourite, then spin.
    await page.getByRole('button', { name: /(Запази любим|Save favourite)/ }).click();
    await expect(page.locator('.rt-fav')).toHaveCount(1);
    await page.getByRole('button', { name: /(Завърти|Spin)/ }).click();
    await expect(page.locator('.rt-result')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /(Следващ рунд|Next round)/ }).click();

    // New round: the felt is clear, Rebet is enabled and repeats the layout.
    await expect(page.locator('.rt-call.has-bet')).toHaveCount(0);
    const rebet = page.getByRole('button', { name: /^(Повтори|Rebet)$/ });
    await expect(rebet).toBeEnabled();
    await rebet.click();
    await expect(voisins).toHaveClass(/has-bet/);
    await expect(page.locator('.rt-track-num.has-bet')).toHaveCount(1);

    // Undo/clear work on the repeated bets as usual.
    await page.getByRole('button', { name: /^(Изчисти|Clear)$/ }).click();
    await expect(page.locator('.rt-call.has-bet')).toHaveCount(0);
    // A saved favourite re-places the whole layout in one tap.
    await page.locator('.rt-fav-play').click();
    await expect(voisins).toHaveClass(/has-bet/);
    await expect(page.locator('.rt-track-num.has-bet')).toHaveCount(1);

    expect(errors).toEqual([]);
  });

  test('sixty-six: match settings in the lobby and the match scoreboard on the table', async ({ page }) => {
    const errors = trackErrors(page);
    await openGame(page, 1);
    const rules = page.locator('.setup-group');
    await expect(rules).toContainText(/Мач до 11|Match to 11/);
    await expect(rules).toContainText(/Само дама|Queen only/);
    await startSolo(page);

    await expect(page.locator('.s66-match')).toBeVisible();
    await expect(page.locator('.s66-match')).toContainText(/Резултат в мача|Match score/);
    await expect(page.locator('.s66-match-goal')).toContainText(/11/);
    await expect(page.locator('.s66-match-score')).toHaveText(['0', '0']);
    await expect(page.locator('.s66-toolbar')).toBeVisible();
    // The hand is dealt: 6 cards in hand, trump visible, stock count shown.
    await expect(page.locator('.s66-card-btn')).toHaveCount(6);
    await expect(page.locator('.s66-bottom .pcard.back')).toHaveCount(6);

    expect(errors).toEqual([]);
  });

  test('one: house-rule toggles are configurable and reach the table', async ({ page }) => {
    const errors = trackErrors(page);
    await openGame(page, 5);
    const toggles = page.locator('.rule-toggle');
    await expect(toggles).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      await expect(toggles.nth(i)).toHaveAttribute('aria-pressed', 'false');
      await toggles.nth(i).click();
      await expect(toggles.nth(i)).toHaveAttribute('aria-pressed', 'true');
      await expect(toggles.nth(i)).toHaveClass(/active/);
    }
    await startSolo(page);
    await expect(page.locator('.one-table')).toBeVisible();
    await expect(page.locator('.one-deck')).toBeVisible();
    // 7 cards dealt to the human; every playable card is clickable.
    await expect(page.locator('.one-cards .one-card')).toHaveCount(7);
    await expect(page.locator('.one-cards .one-card.playable').first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('poker: four-colour deck, sit-out toggle and quick emotes', async ({ page }) => {
    await seedRandom(page, 424242);
    const errors = trackErrors(page);
    await openGame(page, 2);

    const four = page.getByRole('button', { name: /^(Четирицветно|Four-color)$/ });
    await four.click();
    await expect(four).toHaveClass(/active/);

    await startSolo(page);
    await expect(page.locator('.pk-oval')).toBeVisible();
    // Every visible card carries a palette class; with a four-colour deck blue/green appear too.
    const colorClasses = page.locator('.pcard.blue, .pcard.green');
    await expect(colorClasses.first()).toBeVisible({ timeout: 10000 });

    // Emotes: clicking one shows a bubble and is accepted by the reducer.
    const emotes = page.locator('.pk-emote-btn');
    await expect(emotes).toHaveCount(6);
    await emotes.first().click();
    await expect(page.locator('.pk-emote-bubble')).toBeVisible();

    // Sit out folds / skips the seat and the button flips to "sit back in".
    const sitOut = page.getByRole('button', { name: /^(Изчакай извън масата|Sit out)$/ });
    await sitOut.click();
    await expect(page.getByRole('button', { name: /^(Върни се на масата|Sit back in)$/ })).toBeVisible();
    await expect(page.locator('.pk-mine .badge, .pk-seats .badge').first()).toBeVisible();
    await page.getByRole('button', { name: /^(Върни се на масата|Sit back in)$/ }).click();

    expect(errors).toEqual([]);
  });

  test('ludo: pip dice, entry arrows and home-progress pips', async ({ page }) => {
    const errors = trackErrors(page);
    // Force every roll to 6 so the rolled die persists while the player moves.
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
    await openGame(page, 9);
    await startSolo(page);

    await expect(page.locator('.ludo-entry-arrow')).toHaveCount(4);
    await expect(page.locator('.ludo-yard-die')).toHaveCount(4);
    await expect(page.locator('.ludo-progress')).toHaveCount(4);
    await expect(page.locator('.ludo-seat .ludo-progress-pip')).toHaveCount(16);

    // Rolling a 6 shows the pip die on the roll control and on the active yard die.
    await page.locator('.ludo-roll-btn').click();
    await expect(page.locator('.ludo-dice [role="img"]')).toHaveAttribute('aria-label', '6', {
      timeout: 10000,
    });
    await expect(page.locator('.ludo-yard-die.active [role="img"]')).toHaveAttribute('aria-label', '6');

    expect(errors).toEqual([]);
  });

  test('ludo: dragging a legal token onto a glowing destination moves it', async ({ page }) => {
    // Same deterministic die stub: the roll is always a 6 (4 legal moves from the yard).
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
    const errors = trackErrors(page);
    await openGame(page, 9);
    await startSolo(page);

    await page.locator('.ludo-roll-btn').click();
    await expect(page.locator('.ludo-piece.movable').first()).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.ludo-dest').first()).toBeVisible();

    const piece = await page.locator('.ludo-piece.movable').first().boundingBox();
    const dest = await page.locator('.ludo-dest').first().boundingBox();
    expect(piece && dest).toBeTruthy();
    const from = { x: piece!.x + piece!.width / 2, y: piece!.y + piece!.height / 2 };
    const to = { x: dest!.x + dest!.width / 2, y: dest!.y + dest!.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    // Mid-drag the token visibly follows the pointer.
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await expect(page.locator('.ludo-piece.dragging')).toHaveCount(1);
    await page.mouse.up();

    // The drop moved the token: the moving phase is over (a 6 grants another roll),
    // so dest markers and movable pieces are gone and the roll button is back.
    await expect(page.locator('.ludo-dest')).toHaveCount(0);
    await expect(page.locator('.ludo-piece.movable')).toHaveCount(0);
    await expect(page.locator('.ludo-roll-btn')).toBeVisible({ timeout: 10000 });
    expect(errors).toEqual([]);
  });

  test('logo returns to the main menu from inside a running game', async ({ page }) => {
    const errors = trackErrors(page);
    await openGame(page, 2);
    await startSolo(page);
    await expect(page.locator('.pk-oval')).toBeVisible();
    await page.locator('.header .brand').click();
    await expect(page.locator('.game-card')).toHaveCount(10);
    await expect(page.locator('.home-head h1')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('layout: hands live inside the table, roulette splits wheel/felt, chrome floats', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    await openGame(page, 2);
    await startSolo(page);
    // Poker: hero hand inside the felt table, two-column-free layout; header floats (fixed, no bar).
    await expect(page.locator('.table.pk .pk-hero .pk-mine .hand .pcard')).toHaveCount(2);
    expect(await page.locator('.header').evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    await page.goto('/');

    await openGame(page, 5);
    await startSolo(page);
    await expect(page.locator('.table.one-table .one-hero .one-cards .one-card')).toHaveCount(7);

    await page.goto('/');
    await openGame(page, 1);
    await startSolo(page);
    await expect(page.locator('.table.s66 .s66-me .s66-card-btn')).toHaveCount(6);
    await expect(page.locator('.table.s66 .s66-opp .s66-bottom .pcard.back')).toHaveCount(6);

    await page.goto('/');
    await openGame(page, 6);
    await startSolo(page);
    await expect(page.locator('.rt-layout .rt-left .wheel-wrap')).toBeVisible();
    await expect(page.locator('.rt-layout .rt-right .rt-felt .rt-grid')).toBeVisible();
    if (project === 'desktop') {
      const columns = await page
        .locator('.rt-layout')
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      expect(columns).toBe(2);
    }
  });

  test('tetris: W rotates clockwise, A/D move and S soft-drops without errors', async ({ page }) => {
    const errors = trackErrors(page);
    await openGame(page, 8);
    await startSolo(page);
    const canvas = page.locator('.tet-canvas');
    await expect(canvas).toBeVisible();
    await page.keyboard.press('w');
    await page.keyboard.press('a');
    await page.keyboard.press('d');
    await page.keyboard.down('s');
    await page.waitForTimeout(300);
    await page.keyboard.up('s');
    await expect(canvas).toBeVisible();
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
