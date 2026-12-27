// The customer link: an issued quote is opened without an account, shows only what
// the quotation says, and is accepted once.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

const api = process.env.E2E_API_URL || 'http://localhost:3001';

test('an issued quote is shared, read and accepted through its customer link', async ({ page, request, browser }) => {
  // Acceptance needs a complete price, so make sure a price book is in use
  expect((await request.post(`${api}/api/price-books/sample`)).ok()).toBeTruthy();

  const projectName = uniqueName('E2E customer link');
  await createProject(page, projectName);
  const projectUrl = page.url();
  await addPump(page);
  await page.goto(projectUrl);
  await page.getByRole('button', { name: /^new quote$/i }).click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}/);
  const quoteId = page.url().split('/quotes/')[1];

  // No link before the quote is issued
  const section = page.getByRole('region', { name: 'Customer link' });
  await expect(page.getByRole('button', { name: /^issue revision 0$/i })).toBeVisible();
  await expect(section).toHaveCount(0);
  expect((await request.put(`${api}/api/quotes/${quoteId}/share`, { data: {} })).status()).toBe(409);

  await page.getByLabel('Customer', { exact: true }).fill('Acme Water');
  await page.getByLabel('Customer', { exact: true }).blur();
  await expect(page.getByRole('article').getByText('Acme Water').first()).toBeVisible();
  await page.getByRole('button', { name: /^issue revision 0$/i }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: /Issue/ }).click();
  await expect(page.getByRole('combobox', { name: 'Showing' })).toContainText('Revision 0');

  await section.getByRole('button', { name: /^create customer link$/i }).click();
  const address = await section.getByLabel('Customer link address').inputValue();
  expect(address).toMatch(/\/q\/[A-Za-z0-9_-]{32}$/);
  await expect(section.getByText('Not opened yet.')).toBeVisible();

  // What the link gives away: the quotation, and nothing internal
  const token = address.split('/q/')[1];
  const shared = await (await request.get(`${api}/api/public/quotes/${token}?preview=1`)).json();
  expect(shared.quote.customer_name).toBe('Acme Water');
  expect(shared.can_accept).toBe(true);
  expect(JSON.stringify(shared)).not.toMatch(/price_lines|configuration_id|model_id|cost|margin/);
  expect((await request.get(`${api}/api/public/quotes/${'x'.repeat(32)}`)).status()).toBe(404);

  // The customer: a fresh browser with no session
  const context = await browser.newContext();
  const customer = await context.newPage();
  const problems: string[] = [];
  customer.on('pageerror', err => problems.push(err.message));
  await customer.goto(address);
  const sheet = customer.getByRole('article');
  await expect(sheet.getByText('Quotation').first()).toBeVisible();
  await expect(sheet.getByText('Acme Water')).toBeVisible();
  await expect(sheet.getByText(projectName)).toBeVisible();
  await expect(sheet.getByText('Total', { exact: true })).toBeVisible();
  await expect(customer.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(customer.getByRole('button', { name: 'Download or print' })).toBeVisible();

  const form = customer.getByRole('form', { name: 'Accept this quotation' });
  await form.getByLabel('Your name').fill('Ana Ruiz');
  await form.getByLabel(/Purchase order number/).fill('PO-4471');
  await form.getByRole('button', { name: 'Accept quotation' }).click();
  await expect(customer.getByText(/Accepted by Ana Ruiz .*purchase order PO-4471/)).toBeVisible();
  await expect(form).toHaveCount(0);
  expect(problems).toEqual([]);
  await context.close();

  // A second acceptance is refused
  const again = await request.post(`${api}/api/public/quotes/${token}/accept`, { data: { name: 'Someone else' } });
  expect(again.status()).toBe(409);

  // The seller sees it: accepted, won, and the view counted
  await page.reload();
  await expect(section.getByText(/Accepted online by Ana Ruiz .*revision 0, purchase order PO-4471/)).toBeVisible();
  await expect(section.getByText(/Opened 1 time/)).toBeVisible();
  expect((await (await request.get(`${api}/api/quotes/${quoteId}`)).json()).quote.status).toBe('won');

  // Turning the link off stops the address at once
  await section.getByRole('button', { name: 'Turn off link' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
  await expect(section.getByRole('button', { name: /^create customer link$/i })).toBeVisible();
  expect((await request.get(`${api}/api/public/quotes/${token}`)).status()).toBe(404);
});
