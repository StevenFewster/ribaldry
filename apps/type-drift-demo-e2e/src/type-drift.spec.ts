import { expect, test } from '@playwright/test';

// These tests call the live JSONPlaceholder API and wss://echo.websocket.org.

test.describe('ngx-type-drift demo (ng serve)', () => {
  test('a matching interface passes without a modal', async ({ page }) => {
    await page.goto('/');
    const card = page.getByTestId('scenario-get-post');
    await card.getByTestId('run-get-post').click();
    await expect(card.getByTestId('status')).toHaveText('✓ matches');
    await expect(page.getByTestId('drift-modal')).toBeHidden();
  });

  test('the deliberately wrong Todo interface opens the custom onDrift modal', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('run-get-todo').click();
    const modal = page.getByTestId('drift-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('does not match Todo');
    await expect(modal).toContainText('/completed');
    await expect(modal).toContainText('expected string, got boolean');
    await expect(modal).toContainText('/dueDate');
    await page.getByTestId('dismiss').click();
    await expect(modal).toBeHidden();
    await expect(page.getByTestId('scenario-get-todo').getByTestId('status')).toHaveText('✗ drift detected');
  });

  test('console mode reports drift with console.error instead of the modal', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/');
    await page.getByRole('group', { name: 'Drift reporter' }).getByText('console.error', { exact: true }).click();
    await page.getByTestId('run-get-todo').click();
    await expect(page.getByTestId('scenario-get-todo').getByTestId('status')).toHaveText('✗ drift detected');
    await expect(page.getByTestId('drift-modal')).toBeHidden();
    expect(errors.some((e) => e.includes('todos/1') && e.includes('Todo'))).toBe(true);
  });

  test('POST checks both request and response bodies', async ({ page }) => {
    await page.goto('/');
    const card = page.getByTestId('scenario-create-post');
    await card.getByTestId('run-create-post').click();
    await expect(card.getByTestId('status')).toHaveText('✓ matches');
    await expect(card.locator('.checks li')).toHaveCount(2);
  });

  test('WebSocket messages are checked in both directions', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('run-ws-bad').click();
    const modal = page.getByTestId('drift-modal');
    await expect(modal).toContainText('WebSocket out does not match ChatMessage');
    await expect(modal).toContainText('/user');
    await page.getByTestId('dismiss').click();
    await expect(modal).toContainText('WebSocket in does not match ChatMessage');
    await page.getByTestId('dismiss').click();

    await page.getByTestId('run-ws-good').click();
    await expect(page.getByTestId('scenario-ws-good').getByTestId('status')).toHaveText('✓ matches');
  });
});
