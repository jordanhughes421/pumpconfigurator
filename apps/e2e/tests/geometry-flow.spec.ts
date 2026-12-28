// The moving parts of the geometry pages: the flow picture, the sketch that follows
// the edit form, the marked shop modification and the scaling comparison.
import { test, expect } from './fixtures';

const API = process.env.E2E_API_URL || 'http://localhost:3001';

async function seededImpeller(request: import('@playwright/test').APIRequestContext) {
  const get = async (path: string) => (await request.get(`${API}/api/geometry/${path}`)).json() as Promise<Array<{ id: string; modelId: string | null }>>;
  for (const i of await get('impellers')) {
    if (i.modelId && (await get(`volutes?modelId=${i.modelId}`)).length) return i;
  }
  throw new Error('no seeded impeller with a volute');
}

test('watch the flow, change it and pause it', async ({ page, request }) => {
  const impeller = await seededImpeller(request);
  await page.goto(`/geometry/impellers/${impeller.id}`);
  const lab = page.getByTestId('flow-lab');
  await lab.scrollIntoViewIfNeeded();
  await expect(lab.getByText('Impeller and casing match.')).toBeVisible();

  const picture = lab.locator('canvas');
  const frame = () => picture.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const first = await frame();
  await expect.poll(async () => (await frame()) !== first).toBe(true);

  await lab.getByRole('slider').fill('40');
  await expect(lab.getByText('The throat is too large for this flow')).toBeVisible();
  await lab.getByRole('button', { name: 'Ride the impeller' }).click();
  await lab.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(500); // the picture being worked out still arrives
  const still = await frame();
  await page.waitForTimeout(300);
  expect(await frame()).toBe(still);
});

test('the flow picture is still but drawn when the device asks for reduced motion', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/geometry/impellers/${(await seededImpeller(request)).id}`);
  const lab = page.getByTestId('flow-lab');
  await lab.scrollIntoViewIfNeeded();
  await expect(lab.getByRole('button', { name: 'Play' })).toBeVisible();
  const frame = () => lab.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    // Colored water, which only a finished picture has
    let water = 0;
    for (let k = 0; k < px.length; k += 4) if (px[k + 3] > 0 && px[k + 2] > px[k] + 60) water++;
    return water;
  });
  await expect.poll(frame, { timeout: 20_000 }).toBeGreaterThan(10_000);
  const before = await lab.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.waitForTimeout(300);
  expect(await lab.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL())).toBe(before);
});

test('the sketch follows the edit form, and scaling shows both impellers', async ({ page, request }) => {
  const impeller = await seededImpeller(request);
  await page.goto(`/geometry/impellers/${impeller.id}`);
  await page.getByRole('button', { name: 'Edit Geometry' }).click();
  await page.getByLabel(/^D2 max/).fill('401');
  await expect(page.getByTestId('live-sketch').getByText('D2 401 mm').first()).toBeVisible();

  await page.goto(`/geometry/models/${impeller.modelId}/scale`);
  await expect(page.getByTestId('scale-compare').getByRole('img')).toBeVisible();
});
