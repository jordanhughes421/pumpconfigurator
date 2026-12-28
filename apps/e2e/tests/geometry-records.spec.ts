// Modification history and test results on the impeller and volute pages. Both
// pages share one set of components, so each is driven from its own side.
import { test, expect } from './fixtures';

const API = process.env.E2E_API_URL || 'http://localhost:3001';

interface Geometry { id: string; modelId: string | null; patternNumber: string; revision?: string }
interface TestResult { id: string; impellerGeometryId: string; voluteGeometryId: string; speedRpm: number }

for (const own of ['impeller', 'volute'] as const) {
  const other = own === 'impeller' ? 'volute' : 'impeller';

  test(`${own} page: add and delete a test result and a modification`, async ({ page, request }) => {
    const list = async (kind: string, query = '') =>
      await (await request.get(`${API}/api/geometry/${kind}s${query}`)).json() as Geometry[];
    // A part whose model also has a part of the other kind to test it with.
    let part: Geometry | undefined, partner: Geometry | undefined;
    for (const candidate of await list(own)) {
      if (!candidate.modelId) continue;
      const partners = await list(other, `?modelId=${candidate.modelId}`);
      if (partners.length > 0) { part = candidate; partner = partners[0]; break; }
    }
    expect(part, `a seeded ${own} with a ${other} on the same model`).toBeTruthy();
    const results = async () =>
      await (await request.get(`${API}/api/geometry/test-results?${own}GeometryId=${part!.id}`)).json() as TestResult[];
    const before = await results();

    await page.goto(`/geometry/${own}s/${part!.id}`);
    await expect(page.getByRole('heading', { name: `Test Results (${before.length})` })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Modification History \(\d+\)$/ })).toBeVisible();

    // Test result: the form offers the parts of the other kind and saves both sides.
    await page.getByRole('button', { name: '+ Add Test Result' }).click();
    const partnerSelect = page.getByLabel(`${other === 'volute' ? 'Volute' : 'Impeller'} *`);
    await expect(partnerSelect).toHaveValue(partner!.id);
    await page.getByLabel(/^D2 actual/).fill('250');
    await page.getByLabel('Speed (RPM)', { exact: true }).fill('1777');
    await page.getByRole('button', { name: 'Add Test Result', exact: true }).click();
    await expect(page.getByRole('heading', { name: `Test Results (${before.length + 1})` })).toBeVisible();

    const added = (await results()).find(r => !before.some(b => b.id === r.id));
    expect(added?.speedRpm).toBe(1777);
    expect(added?.[`${own}GeometryId`]).toBe(part!.id);
    expect(added?.[`${other}GeometryId`]).toBe(partner!.id);

    // Modification: recorded against this part, then deleted again.
    const modHeading = page.getByRole('heading', { name: /^Modification History \(\d+\)$/ });
    const modsBefore = Number((await modHeading.textContent())!.match(/\((\d+)\)/)![1]);
    await page.getByRole('button', { name: '+ Add Modification' }).click();
    const code = `E2E-${Date.now().toString(36)}`;
    await page.getByLabel('Code *').fill(code);
    await page.getByRole('button', { name: 'Add Modification', exact: true }).click();
    await expect(page.getByRole('heading', { name: `Modification History (${modsBefore + 1})` })).toBeVisible();
    const modCard = page.locator('div.bg-zinc-950').filter({ hasText: code });
    await expect(modCard.getByText(own === 'impeller' ? 'trim' : 'cutwater', { exact: true })).toBeVisible();
    await modCard.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Delete this modification?')).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: `Modification History (${modsBefore})` })).toBeVisible();

    // Delete the test result that was added.
    await request.delete(`${API}/api/geometry/test-results/${added!.id}`);
    await page.reload();
    await expect(page.getByRole('heading', { name: `Test Results (${before.length})` })).toBeVisible();
  });
}

test('a test is compared with the predicted curve at its own speed and diameter', async ({ page, request }) => {
  const impellers = await (await request.get(`${API}/api/geometry/impellers`)).json() as Geometry[];
  const trimmed = impellers.find(i => i.patternNumber === '[SAMPLE]-IMP-6413-B')!;
  const existing = await (await request.get(`${API}/api/geometry/test-results?impellerGeometryId=${trimmed.id}`)).json() as TestResult[];
  const seeded = existing.find(t => t.speedRpm === 1750)!;

  const scaled: URL[] = [];
  page.on('request', r => { if (r.url().includes('/scaled?')) scaled.push(new URL(r.url())); });
  await page.goto(`/geometry/impellers/${trimmed.id}`);
  await page.getByRole('cell', { name: /15 pts/ }).click();
  const summary = page.getByTestId('predicted-comparison');
  await expect(summary.getByTestId('predicted-verdict')).toContainText('of the predicted head');
  await expect(summary.getByTestId('predicted-verdict')).toContainText('1750 rpm and 310 mm');
  await expect(summary).not.toContainText('Approximate');
  await expect(summary.getByRole('row', { name: /Best efficiency point/ })).toContainText('%');
  // Before the trim the impeller was at its full diameter, so that series has its own curve.
  expect(scaled.map(x => `${x.searchParams.get('speed')} ${x.searchParams.get('diameter')}`).sort()).toEqual(['1750 310', '1750 330']);

  // A flow nobody tested is not checked, rather than passed.
  await summary.getByLabel(/^Duty flow/).fill('900');
  await expect(summary.getByRole('row', { name: /Duty flow/ })).toContainText('Not checked: outside the tested flows');

  // The same test without its speed is still compared, and says it is approximate.
  const made = await request.post(`${API}/api/geometry/test-results`, { data: {
    impellerGeometryId: trimmed.id, voluteGeometryId: seeded.voluteGeometryId, d2ActualMm: 310, speedRpm: null,
    dataPointsAfter: [[0, 72], [80, 66], [140, 58], [200, 54]].map(([q, h]) => ({ q, h, p: 0, eta: 0, npshr: 0 })),
  } });
  expect(made.status()).toBe(201);
  const { id } = await made.json() as TestResult;
  try {
    await page.reload();
    await page.getByRole('cell', { name: /4 pts/ }).click();
    await expect(summary.getByTestId('predicted-verdict')).toContainText('Approximate comparison');
    await expect(summary).toContainText('the test speed was not recorded');
  } finally {
    await request.delete(`${API}/api/geometry/test-results/${id}`);
  }
});
