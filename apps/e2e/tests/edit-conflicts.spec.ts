// Two people edit the same pump, quote or material: nobody's change is overwritten without
// a word, and changes to different fields do not get in each other's way.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

const api = process.env.E2E_API_URL || 'http://localhost:3001';

test('a save over a colleague’s newer value is refused and shows their value', async ({ page, request }) => {
  const projectId = await createProject(page, uniqueName('E2E conflicts'));
  await addPump(page);
  const id = page.url().match(/configure\/([0-9a-f-]{36})/)![1];
  const tag = async () => (await (await request.get(`${api}/api/configurations/${id}`)).json()).tagNumber;
  const setTag = async (from: string, to: string) => {
    await page.getByRole('button', { name: from, exact: true }).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(to);
    await page.keyboard.press('Enter');
  };
  await request.put(`${api}/api/configurations/${id}`, { data: { tag_number: 'P-101' } });
  await page.reload();
  await expect(page.getByRole('button', { name: 'P-101', exact: true })).toBeVisible();

  // A colleague changes the tag while this page shows the old one
  expect((await request.put(`${api}/api/configurations/${id}`, { data: { tag_number: 'P-THEIRS' } })).ok()).toBeTruthy();
  await setTag('P-101', 'P-MINE');
  await expect(page.getByText(/someone else changed the tag/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'P-THEIRS', exact: true })).toBeVisible();
  expect(await tag()).toBe('P-THEIRS');

  // Having seen it, the change goes through; a colleague's change to another field stays
  expect((await request.put(`${api}/api/configurations/${id}`, { data: { service: 'Boiler feed' } })).ok()).toBeTruthy();
  await setTag('P-THEIRS', 'P-MINE');
  await expect.poll(tag).toBe('P-MINE');
  await expect(page.getByRole('button', { name: 'Boiler feed', exact: true })).toBeVisible();

  // The same on a quote
  const quote = (await (await request.post(`${api}/api/quotes`, { data: { project_id: projectId } })).json()).quote;
  await page.goto(`/quotes/${quote.id}`);
  const customer = page.getByLabel('Customer', { exact: true });
  await expect(customer).toHaveValue('');
  expect((await request.put(`${api}/api/quotes/${quote.id}`, { data: { customer_name: 'Their customer' } })).ok()).toBeTruthy();
  await customer.fill('My customer');
  await customer.blur();
  await expect(page.getByText(/someone else changed the customer/).first()).toBeVisible();
  await expect(customer).toHaveValue('Their customer');
});

test('a form sends only its own changes, and one material can be changed beside another', async ({ request }) => {
  const list = await (await request.get(`${api}/api/materials`)).json();
  const m = list[0];
  const save = (data: object) => request.put(`${api}/api/materials/${m.id}`, { data });
  try {
    expect((await save({ notes: 'theirs' })).ok()).toBeTruthy();
    // The form was opened before: it sends the old notes along with a new hardness
    const mine = await save({ notes: m.notes, hardness_min_bhn: 123, based_on: { notes: m.notes, hardness_min_bhn: m.hardnessMinBhn } });
    expect(mine.ok()).toBeTruthy();
    expect(await mine.json()).toMatchObject({ notes: 'theirs', hardnessMinBhn: '123' });
    const clash = await save({ hardness_min_bhn: 99, based_on: { hardness_min_bhn: m.hardnessMinBhn } });
    expect(clash.status()).toBe(409);
    expect(await clash.json()).toMatchObject({ code: 'EDIT_CONFLICT', fields: ['hardness_min_bhn'] });
  } finally {
    await save({ notes: m.notes, hardness_min_bhn: m.hardnessMinBhn });
  }
});
