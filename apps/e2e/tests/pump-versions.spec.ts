// Saved versions of a pump: the one kept when it is picked, one saved by hand, and
// what changed between them, grouped and with the unchanged fields hidden.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

const API = process.env.E2E_API_URL || 'http://localhost:3001';

test('save a version of a pump and read what changed', async ({ page, request }) => {
  const projectId = await createProject(page, uniqueName('E2E versions'));
  await addPump(page);
  const configUrl = page.url().split('?')[0];
  const configId = configUrl.split('/').pop()!;

  // Picked and not touched: version 1 is there and nothing has changed since
  await page.getByRole('navigation', { name: 'Pages for this pump' }).getByRole('button', { name: /More/ }).click();
  await page.getByRole('menuitem', { name: 'Versions' }).click();
  await expect(page.getByRole('heading', { name: 'Versions of this pump' })).toBeVisible();
  await expect(page.getByTestId('version-state')).toHaveText('Nothing has changed since version 1');
  await expect(page.getByText('As first picked', { exact: true })).toBeVisible();

  // Change the seal, one material and the project's certifications
  const config = await (await request.get(`${API}/api/configurations/${configId}`)).json();
  const impeller = config.materialSelections.find((m: { componentKey: string }) => m.componentKey === 'impeller');
  const options = await (await request.get(`${API}/api/materials`)).json();
  const other = (Array.isArray(options) ? options : options.materials).find((m: { id: string }) => m.id !== impeller.materialId);
  expect((await request.put(`${API}/api/configurations/${configId}`, {
    data: { seal_type: 'cartridge_single', material_selections: [{ component_key: 'impeller', material_id: other.id }] },
  })).ok()).toBe(true);
  expect((await request.put(`${API}/api/projects/${projectId}`, { data: { certifications: ['NSF372'] } })).ok()).toBe(true);

  await page.reload();
  await expect(page.getByTestId('version-state')).toContainText(/\d+ changes since version 1/);
  const changes = page.getByTestId('version-changes');
  await expect(changes.getByRole('table', { name: 'Seal, motor, drive and baseplate' })).toContainText('Cartridge Single');
  await expect(changes.getByRole('table', { name: 'Materials', exact: true }).getByRole('row')).toHaveCount(2);
  await expect(changes.getByRole('table', { name: 'Certifications' }).getByRole('row', { name: /NSF372/ })).toContainText('Not requiredRequired');
  // Fields that stayed the same are out of the way until asked for
  await expect(changes.getByRole('table', { name: 'Pump selection' })).toHaveCount(0);
  await changes.getByLabel(/Show \d+ unchanged/).check();
  await expect(changes.getByRole('table', { name: 'Pump selection' })).toBeVisible();

  await page.getByLabel('Note (optional)').fill('Stainless impeller');
  await page.getByRole('button', { name: 'Save version 2' }).click();
  await expect(page.getByTestId('version-state')).toHaveText('Nothing has changed since version 2');
  await expect(page.getByLabel('Compare from')).toHaveValue('1');
  await expect(page.getByLabel('Compare to')).toHaveValue('2');

  // The other way round, from the address
  await page.goto(`${configUrl}/versions?from=2&to=1`);
  await expect(page.getByTestId('version-changes').getByRole('table', { name: 'Certifications' }).getByRole('row', { name: /NSF372/ })).toContainText('RequiredNot required');
});
