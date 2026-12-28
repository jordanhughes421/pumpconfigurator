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

    // Both sections are folded in the Simple view.
    await page.getByRole('heading', { name: /^Test Results/ }).click();
    await page.getByRole('heading', { name: /^Modification History/ }).click();

    // Test result: the form offers the parts of the other kind and saves both sides.
    await page.getByRole('button', { name: '+ Add Test Result' }).click();
    const partnerSelect = page.getByLabel(`${other === 'volute' ? 'Volute' : 'Impeller'} *`);
    await expect(partnerSelect).toHaveValue(partner!.id);
    await page.getByLabel(/^D2 actual/).fill('250');
    await page.getByLabel('Speed (RPM) *').fill('1777');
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
    const modCard = page.getByTestId('modification').filter({ hasText: code });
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
