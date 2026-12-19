import { test, expect, type Page } from '@playwright/test';

/**
 * Phase 2 E2E: per-game chips (no shared wallet), host-chosen starting chips &
 * table rules, pot stake, bet limits, per-player results table and lifetime stats.
 */

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function openSetup(page: Page, index: number) {
  await page.goto('/');
  await expect(page.locator('.game-card')).toHaveCount(10);
  await page.locator('.game-card').nth(index).click();
  await expect(page.locator('.btn.primary.lg.block')).toBeVisible();
}

async function startSolo(page: Page) {
  await page.locator('.btn.primary.lg.block').click();
}

test.describe('Phase 2 — per-game chips', () => {
  test('no shared wallet in the header; starting chips presets and Blackjack table rules flow into the game', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    // The old shared wallet + refill are gone from the header.
    await expect(page.locator('.wallet')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /\+500/ })).toHaveCount(0);

    await page.locator('.game-card').nth(0).click(); // Blackjack
    const chipsField = page.locator('.field', { hasText: 'Начални чипове' }).first();
    for (const preset of ['500', '1,000', '5,000', '10,000']) {
      await expect(chipsField.getByRole('button', { name: preset, exact: true })).toBeVisible();
    }
    await chipsField.getByRole('button', { name: '5,000', exact: true }).click();
    await expect(chipsField.getByRole('button', { name: '5,000', exact: true })).toHaveClass(/active/);

    // Table rules: min bet, decks, dealer soft 17.
    const rules = page.locator('.setup-group');
    await expect(rules).toContainText('Правила на масата');
    await rules.getByRole('button', { name: '25', exact: true }).click(); // min bet 25
    await rules.getByRole('button', { name: '2', exact: true }).click(); // 2 decks
    await rules.getByRole('button', { name: 'Взема' }).click(); // dealer hits soft 17
    await expect(rules.getByRole('button', { name: '2', exact: true })).toHaveClass(/active/);
    await expect(rules.getByRole('button', { name: 'Взема' })).toHaveClass(/active/);

    await startSolo(page);
    await expect(page.locator('.bj-seat-head .chips')).toHaveText('5,000');
    // The deal button clamps to the configured minimum bet.
    const deal = page.getByRole('button', { name: /Раздай · 25/ });
    await expect(deal).toBeVisible();
    await deal.click();
    // The bet is on the table with 25 chips, regardless of the dealt cards.
    await expect(page.locator('.bj-seat-foot .tag').first()).toContainText('25');
    await expect(page.getByRole('button', { name: /Раздай/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Roulette: min bet clamps chip clicks, cash-out shows the results table and lifetime stats', async ({ page }) => {
    const errors = trackErrors(page);
    await openSetup(page, 6); // Roulette

    const rules = page.locator('.setup-group');
    await expect(rules).toContainText('Макс. на единично число');
    await rules.getByRole('button', { name: '25', exact: true }).click(); // min bet 25
    await startSolo(page);

    await expect(page.locator('.rt-limits, .panel.controls')).toContainText('Залог: мин. 25');

    // Default chip is 5, but the minimum bet is 25 → 25 is placed.
    await page.locator('.rt-out.red').click();
    await expect(page.locator('.rt-chips strong')).toHaveText('975');
    await expect(page.locator('.rt-stake strong')).toHaveText('25');

    // Clear returns the stake; cash out before any spin.
    await page.getByRole('button', { name: 'Изчисти' }).click();
    await expect(page.locator('.rt-chips strong')).toHaveText('1,000');
    await page.getByRole('button', { name: /Прибери чиповете/ }).click();

    // Results modal: per-player table with start / end / profit.
    const modal = page.locator('.overlay .modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('Край на играта');
    const table = modal.locator('.results-table');
    await expect(table).toBeVisible();
    await expect(table.locator('.results-head')).toContainText('Играч');
    await expect(table.locator('.results-head')).toContainText('Начало');
    await expect(table.locator('.results-head')).toContainText('Край');
    await expect(table.locator('.results-head')).toContainText('Резултат');
    const myRow = table.locator('.results-row.me');
    await expect(myRow).toContainText('Ти');
    await expect(myRow).toContainText('1,000');
    await expect(myRow.locator('.num').last()).toHaveText('0');
    await expect(modal.locator('.results-lifetime')).toContainText('Общо за играта');
    await expect(modal.locator('.results-lifetime')).toContainText('1 сесии');

    // Lifetime stats persisted per game.
    const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cointable.gamestats.v1') ?? 'null'));
    expect(stats.roulette).toMatchObject({ sessions: 1, profit: 0 });

    // Play again restarts the same solo configuration.
    await page.getByRole('button', { name: 'Играй отново' }).click();
    await expect(page.locator('.overlay')).toHaveCount(0);
    await expect(page.locator('.rt-chips strong')).toHaveText('1,000');
    expect(errors).toEqual([]);
  });

  test('pot games: starting chips + stake build the pot', async ({ page }) => {
    const errors = trackErrors(page);
    await openSetup(page, 9); // Ludo

    const chipsField = page.locator('.field', { hasText: 'Начални чипове' }).first();
    await expect(chipsField).toContainText('Залог в пота');
    await chipsField.getByRole('button', { name: '250', exact: true }).click(); // stake 250

    const setupPanel = page.locator('.panel');
    // 2 seats in the solo setup by default: pot = 500, each player keeps a 750 stack.
    await expect(setupPanel).toContainText('потът е 500');
    await expect(setupPanel).toContainText('стек 750');

    await startSolo(page);
    await expect(page.locator('.ludo-board')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('host mode shows the host-chosen starting chips for everyone (no guest buy-in range)', async ({ page }) => {
    const errors = trackErrors(page);
    await openSetup(page, 9); // Ludo (multiplayer)
    await page.locator('.seg').getByRole('button', { name: 'Създай стая' }).click();
    // Host mode: everyone starts with the host's chosen chips.
    const chipsField = page.locator('.field', { hasText: 'Начални чипове' }).first();
    await expect(chipsField).toContainText('за всички');
    const primary = page.locator('.btn.primary.lg.block');
    await expect(primary).toHaveText('Създай стая');
    // The lobby-facing rules are set on the same screen (pot stake for Ludo).
    await expect(chipsField).toContainText('Залог в пота');
    expect(errors).toEqual([]);
  });

  test('poker host settings (blinds, timer, rebuys) flow into the game', async ({ page }) => {
    const errors = trackErrors(page);
    await openSetup(page, 2); // Poker (solo only)
    const rules = page.locator('.setup-group');
    await expect(rules).toContainText('Блайндове');
    await rules.getByRole('button', { name: '25/50' }).click();
    await rules.getByRole('button', { name: '15 сек' }).click();
    await rules.getByRole('button', { name: /Ребай при 0 чипа/ }).click();
    await expect(rules.getByRole('button', { name: /Ребай при 0 чипа/ })).toHaveAttribute('aria-pressed', 'true');

    await startSolo(page);
    // The game bar shows the blinds from the host settings.
    await expect(page.locator('.game-bar')).toContainText('25/50');
    await expect(page.locator('.pk-pot')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('fishing earns chips into its own results (no shared wallet)', async ({ page }) => {
    const errors = trackErrors(page);
    await openSetup(page, 7); // Fishing
    await startSolo(page);
    await expect(page.getByRole('button', { name: 'Хвърли въдицата' })).toBeVisible();
    await page.getByRole('button', { name: /Прибери чиповете/ }).click();

    const modal = page.locator('.overlay .modal');
    await expect(modal).toBeVisible();
    const table = modal.locator('.results-table');
    await expect(table).toBeVisible();
    const row = table.locator('.results-row.me');
    await expect(row).toContainText('Ти');
    await expect(row.locator('.num').last()).toHaveText('0');
    await expect(modal.locator('.results-lifetime')).toContainText('1 сесии');
    const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cointable.gamestats.v1') ?? 'null'));
    expect(stats.fishing).toMatchObject({ sessions: 1 });
    expect(errors).toEqual([]);
  });
});
