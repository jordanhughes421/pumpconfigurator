// Finding your way: tabs that live in the address, one breadcrumb trail on
// every page, and the switcher between a job's pumps.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

const api = process.env.E2E_API_URL || 'http://localhost:3001';
const configIdOf = (url: string) => url.match(/\/configure\/([0-9a-f-]{36})/)![1];

test('pump pages lead back to the job and switch pumps on the same page', async ({ page, request }) => {
  const name = uniqueName('E2E navigation');
  const projectId = await createProject(page, name);
  await addPump(page);
  const first = configIdOf(page.url());
  await page.goto(`/projects/${projectId}`);
  await addPump(page, '200', '40');
  const second = configIdOf(page.url());
  for (const [id, tag] of [[first, 'NAV-1'], [second, 'NAV-2']]) {
    const r = await request.put(`${api}/api/configurations/${id}`, { data: { tag_number: tag } });
    expect(r.ok()).toBeTruthy();
  }

  await page.goto(`/projects/${projectId}/configure/${first}/datasheet`);
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(trail.getByText('Data sheet')).toHaveAttribute('aria-current', 'page');
  const switcher = trail.getByLabel('Pump in this job');
  await expect(switcher).toHaveValue(first);

  // The menu keeps the page you are on
  await switcher.selectOption(second);
  await expect(page).toHaveURL(new RegExp(`/configure/${second}/datasheet$`));
  // So do previous and next
  await trail.getByRole('link', { name: /pump: NAV-1$/ }).click();
  await expect(page).toHaveURL(new RegExp(`/configure/${first}/datasheet$`));

  // The configurator step carries over too
  await page.goto(`/projects/${projectId}/configure/${first}?tab=motor`);
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByLabel('Pump in this job').selectOption(second);
  await expect(page).toHaveURL(new RegExp(`/configure/${second}\\?tab=motor$`));

  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`));
});

test('catalog and model setup tabs stay in the address through reload and Back', async ({ page, request }) => {
  await page.goto('/catalog');
  const sections = page.getByRole('navigation', { name: 'Catalog sections' });
  await sections.getByRole('link', { name: 'Prices', exact: true }).click();
  await expect(page).toHaveURL(/\/catalog\?tab=prices$/);
  await page.reload();
  await expect(sections.getByRole('link', { name: 'Prices', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(sections.getByRole('link', { name: 'Pumps', exact: true })).toHaveAttribute('aria-current', 'page');

  const families = await (await request.get(`${api}/api/pumps/families`)).json() as Array<{ models: Array<{ id: string; modelCode: string }> }>;
  const model = families.flatMap(f => f.models)[0];
  await page.goto(`/catalog/models/${model.id}?tab=history`);
  const tabs = page.getByRole('navigation', { name: 'Model setup sections' });
  await expect(tabs.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(trail.getByText('History')).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('link', { name: 'Constructions' }).click();
  await expect(page).toHaveURL(/\?tab=constructions$/);
  await page.goBack();
  await expect(tabs.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
  await trail.getByRole('link', { name: 'Catalog' }).click();
  await expect(page).toHaveURL(/\/catalog$/);
});
