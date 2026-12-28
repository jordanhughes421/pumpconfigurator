import { test as base, expect, type Page } from '@playwright/test';

/**
 * Every test fails on an uncaught error in the page or a 5xx answer from the API,
 * even when the screen still looks right.
 */
export const test = base.extend<{ problems: string[] }>({
  problems: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', err => problems.push(`Page error: ${err.message}`));
    page.on('response', res => {
      if (res.status() >= 500) problems.push(`${res.status()} from ${res.request().method()} ${res.url()}`);
    });
    await use(problems);
    expect(problems, 'errors seen while the test ran').toEqual([]);
  }, { auto: true }],
});

export { expect };

/** Create a project from the project list and land on its page. Returns the project id. */
export async function createProject(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: /^new project$/i }).first().click();
  await page.getByPlaceholder('Project name', { exact: true }).fill(name);
  await page.getByRole('button', { name: /^create( project)?$/i }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  return page.url().split('/projects/')[1];
}

/** Search for the duty point (by default one with pumps in their preferred region, so they can be quoted) and pick the top ranked pump. Lands on the configurator. */
export async function addPump(page: Page, flow = '150', head = '50'): Promise<void> {
  await page.getByRole('button', { name: /^add (pump|the first pump)$/i }).first().click();
  await page.waitForURL(/\/select$/);
  await page.getByLabel(/^Flow/).fill(flow);
  await page.getByLabel(/^Head/).fill(head);
  await page.getByRole('button', { name: /^search pumps$/i }).click();
  await expect(page.getByText(/\d+ pumps? for /)).toBeVisible();
  await page.getByRole('button', { name: 'Select', exact: true }).first().click();
  await page.waitForURL(/\/configure\/[0-9a-f-]{36}/);
}

export const uniqueName = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;
