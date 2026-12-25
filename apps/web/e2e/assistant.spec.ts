import { test, expect } from '@playwright/test';

// Needs a signed-in Clerk session, which CI does not have yet. Save one locally with
//   pnpm exec playwright codegen --save-storage=e2e/.auth/user.json http://localhost:4173
// (sign in, then close the window) and run with E2E_STORAGE_STATE=e2e/.auth/user.json.
// The assistant endpoint is stubbed, so no model is needed; the rest of the API is real.
const storageState = process.env.E2E_STORAGE_STATE;
test.skip(!storageState, 'E2E_STORAGE_STATE (a signed-in Clerk session) is not set');
test.use({ storageState });

test('a signed-in user asks the assistant and opens a cited service', async ({ page }) => {
  let asked: unknown = null;
  await page.route('**/api/v1/assistant/query', async (route) => {
    asked = route.request().postDataJSON();
    await route.fulfill({
      json: {
        answer: 'Platform Identity owns the Authentication Gateway [S1].',
        grounded: true,
        citations: [
          {
            kind: 'service',
            serviceId: 'svc-auth-001',
            serviceName: 'Authentication Gateway',
            asOf: new Date().toISOString(),
          },
        ],
      },
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Ask DaleelEx' }).click();

  const drawer = page.getByRole('dialog', { name: 'Ask DaleelEx' });
  await drawer.getByLabel('Your question').fill('Who owns the authentication gateway?');
  await drawer.getByRole('button', { name: 'Ask' }).click();

  await expect(drawer.getByText('Platform Identity owns the Authentication Gateway')).toBeVisible();
  expect(asked).toEqual({ question: 'Who owns the authentication gateway?' });

  await drawer.getByRole('link', { name: /Authentication Gateway/ }).click();

  await expect(page).toHaveURL(/\/services\?service=svc-auth-001/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Authentication Gateway' })).toBeVisible();
});
