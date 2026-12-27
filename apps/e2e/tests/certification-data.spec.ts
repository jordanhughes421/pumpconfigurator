// Certification data in Model setup: wetted areas, part origin and cost, and the NSF 372
// and BABA checks that stop reading "not evaluated" once it is complete.
import { test, expect, uniqueName } from './fixtures';

const api = process.env.E2E_API_URL || 'http://localhost:3001';

test('certification data entered on the model lets NSF 372 and BABA be evaluated', async ({ page, request }) => {
  const send = async (method: 'get' | 'post' | 'put', path: string, data?: unknown) => {
    const r = await request[method](`${api}${path}`, data === undefined ? undefined : { data });
    expect(r.ok(), `${method} ${path}: ${r.status()}`).toBeTruthy();
    return r.json();
  };
  // A model of its own, so other tests keep the seeded ones as they are
  type Family = { models: Array<{ id: string; modelCode: string }> };
  const code = uniqueName('CERT');
  const imported = await request.post(`${api}/api/import/pumps/apply`, {
    headers: { 'Content-Type': 'text/csv' },
    data: 'Family,Pump type,Model,Size,Impeller diameter (mm),Speed (rpm),Rated flow (m³/h),Rated head (m),Model max impeller (mm),Model min impeller (mm),Model rated speed (rpm)\n'
      + `E2E certification,OH2,${code},${code}/200,200,2950,50,30,210,160,2950\n`,
  });
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const model = (await send('get', '/api/pumps/families') as Family[]).flatMap(f => f.models).find(m => m.modelCode === code)!;
  await send('post', `/api/pumps/models/${model.id}/parts/build`, {});

  const base = `/api/pumps/models/${model.id}/certification-data`;
  const data = await send('get', base) as { sizes: { id: string }[]; parts: { id: string; component_key: string; display_name: string; is_wetted: boolean }[] };
  const sizeId = data.sizes[0].id;

  // A pump of the model with a material on every part
  const project = await send('post', '/api/projects', { name: uniqueName('E2E certification'), certifications: ['NSF372', 'BABA'] }) as { id: string };
  const pump = await send('post', '/api/configurations', { project_id: project.id, pump_size_id: sizeId, duty_flow_m3h: 50, duty_head_m: 30, npsha_m: 8 }) as { id: string };
  const list = await send('get', `/api/pumps/models/${model.id}/parts`) as { parts: { component_key: string; materials: { material_id: string; is_default: boolean }[] }[] };
  await send('put', `/api/configurations/${pump.id}`, {
    material_selections: list.parts.filter(p => p.materials.length > 0).map(p => ({ component_key: p.component_key, material_id: (p.materials.find(m => m.is_default) ?? p.materials[0]).material_id })),
  });
  const codes = async () => (await send('post', `/api/configurations/${pump.id}/validate`, {}) as { messages: { code: string; tier: string }[] }).messages
    .filter(m => /^(NSF372|BABA)_(NOT|VIOL)/.test(m.code)).map(m => `${m.tier} ${m.code}`).sort();
  expect(await codes()).toEqual(['warning BABA_NOT_EVALUATED', 'warning NSF372_NOT_EVALUATED']);

  // The compliance step leads to the place where the data goes
  await page.goto(`/projects/${project.id}/configure/${pump.id}?tab=compliance`);
  await page.getByRole('link', { name: /open certification data/i }).first().click();
  await expect(page).toHaveURL(new RegExp(`/catalog/models/${model.id}\\?tab=certification`));

  // One part on screen, the others through the same routes
  const [first, ...rest] = data.parts.filter(p => p.is_wetted);
  await page.getByLabel(`Wetted area of ${first.display_name} (cm²)`).fill('1200');
  await page.getByLabel(`Wetted area of ${first.display_name} (cm²)`).blur();
  await expect(page.getByRole('status').filter({ hasText: 'Wetted area: 1 of' })).toBeVisible();
  await page.getByLabel('Bare pump made in the US', { exact: true }).selectOption('yes');
  await expect(page.getByLabel('Bare pump made in the US', { exact: true })).toHaveValue('yes');
  await page.getByLabel(`Origin of ${first.display_name}`).selectOption('yes');
  await page.getByLabel(`Cost of ${first.display_name}`).fill('9000');
  await page.getByLabel(`Cost of ${first.display_name}`).blur();
  await expect(page.getByText('Cost: 1 of')).toBeVisible();

  for (const p of rest) await send('put', `${base}/sizes/${sizeId}/areas/${p.component_key}`, { wetted_area_cm2: 100 });
  for (const p of data.parts.filter(x => x.id !== first.id)) await send('put', `${base}/parts/${p.id}`, { is_domestic: false, component_cost: 10 });
  expect(await codes()).toEqual([]);

  // Most of the cost from abroad fails the 55 % test
  await send('put', `${base}/parts/${first.id}`, { is_domestic: false });
  expect(await codes()).toEqual(['cert_block BABA_VIOLATION']);
});
