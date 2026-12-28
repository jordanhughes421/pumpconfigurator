// Demo mode: the guided tour builds a sample project, walks through the main screens
// and removes its sample data without touching anything else.
import { test, expect } from './fixtures';

const api = process.env.E2E_API_URL || 'http://localhost:3001';

test('the tour walks a sample job and removes its data afterwards', async ({ page, request }) => {
  await request.delete(`${api}/api/demo`);
  const before = await (await request.get(`${api}/api/quotes`)).json();
  const projectsBefore = (await (await request.get(`${api}/api/projects`)).json()).length;

  await page.goto('/');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  const tour = page.getByRole('region', { name: 'Guided tour' });
  await expect(tour.getByRole('heading', { name: 'A sample job' })).toBeVisible();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: /^Demo: /, level: 1 })).toBeVisible();
  const total = Number((await tour.getByText(/step 1 of \d+/).textContent())!.match(/of (\d+)/)![1]);
  expect(total).toBe(9);

  const next = tour.getByRole('button', { name: 'Next' });
  await next.click();
  await expect(tour.getByRole('heading', { name: 'From a duty point to ranked pumps' })).toBeVisible();
  await expect(page.getByText(/\d+ pumps? for 120\.0 m³\/h at 45\.0 m/)).toBeVisible();

  await next.click();
  await expect(page.getByRole('slider', { name: 'Impeller trim diameter' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Impeller trim diameter' })).toHaveClass(/tour-highlight/);

  await next.click();
  await expect(page).toHaveURL(/tab=materials/);
  await next.click();
  await expect(page).toHaveURL(/\/datasheet$/);
  await expect(page.getByRole('article').first()).toBeVisible();
  await next.click();
  await expect(page).toHaveURL(/\/bom$/);
  await expect(page.getByRole('article').getByText('Bill of materials').first()).toBeVisible();

  await next.click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}\?rev=0$/);
  await expect(page.getByRole('article').getByRole('heading', { name: 'DEMO-0001' })).toBeVisible();

  // Back and forward keep the place; a reload does too
  await tour.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/bom$/);
  await next.click();
  await next.click();
  await expect(tour.getByRole('heading', { name: 'The customer accepts online' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Customer link' })).toHaveClass(/tour-highlight/);
  const href = await tour.getByRole('link', { name: 'Open what the customer sees' }).getAttribute('href');
  expect(href).toMatch(/^\/q\/[A-Za-z0-9_-]{32}\?preview=1$/);
  await page.reload();
  await expect(tour.getByRole('heading', { name: 'The customer accepts online' })).toBeVisible();

  // The sample quote took no real quote number
  const during = await (await request.get(`${api}/api/quotes`)).json();
  expect(during.quotes.filter((q: { number: string }) => q.number.startsWith('Q-')).length)
    .toBe(before.quotes.filter((q: { number: string }) => q.number.startsWith('Q-')).length);

  await next.click();
  await expect(tour.getByRole('heading', { name: 'That was the tour' })).toBeVisible();
  await expect(page.getByText('Demo', { exact: true })).toBeVisible();
  await tour.getByRole('button', { name: 'Remove sample data' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove sample data' }).click();
  await expect(tour).toHaveCount(0);
  await expect(page.getByText('Demo', { exact: true })).toHaveCount(0);

  expect((await (await request.get(`${api}/api/demo`)).json()).exists).toBe(false);
  expect((await (await request.get(`${api}/api/projects`)).json()).length).toBe(projectsBefore);
  expect((await request.get(`${api}/api${href!.replace('/q/', '/public/quotes/').split('?')[0]}`)).status()).toBe(404);
});

test('ending the tour keeps the sample project, which is removed from the project list', async ({ page, request }) => {
  await request.delete(`${api}/api/demo`);
  await page.goto('/?tour=1');
  const tour = page.getByRole('region', { name: 'Guided tour' });
  await expect(tour.getByRole('heading', { name: 'A sample job' })).toBeVisible();
  await tour.getByRole('button', { name: 'End tour' }).click();
  await expect(tour).toHaveCount(0);

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Take the tour again' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove sample data' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove sample data' }).click();
  await expect(page.getByRole('button', { name: 'Take the tour', exact: true })).toBeVisible();
  expect((await (await request.get(`${api}/api/demo`)).json()).exists).toBe(false);
});
