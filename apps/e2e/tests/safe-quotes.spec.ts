// A pump that fails its checks cannot be quoted without engineering's reason, impossible
// values are refused, and an ordered quote can no longer change or lose its pumps.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

const api = process.env.E2E_API_URL || 'http://localhost:3001';

test('a cavitating pump is held back until engineering gives a reason, and a won quote is locked', async ({ page, request }) => {
  expect((await request.post(`${api}/api/price-books/sample`)).ok()).toBeTruthy();
  const projectId = await createProject(page, uniqueName('E2E safe quotes'));
  await addPump(page);
  const good = await (await request.get(`${api}/api/configurations/${page.url().match(/configure\/([0-9a-f-]{36})/)![1]}`)).json();
  // Complete without being opened: the materials were saved with the pump
  expect(good.materialSelections.length).toBeGreaterThan(10);

  // The same pump with almost no NPSH available, a motor far too small and at the wrong speed
  const base = { project_id: projectId, pump_size_id: good.pumpSizeId, tag_number: 'P-BAD', duty_flow_m3h: 150, duty_head_m: 50, npsha_m: 0.5, impeller_trim_mm: Number(good.impellerTrimMm), speed_rpm: good.speedRpm };
  for (const wrong of [{ speed_rpm: -5 }, { speed_rpm: 99999 }, { impeller_trim_mm: 1 }, { duty_flow_m3h: -10 }, { num_stages: 0 }]) {
    expect((await request.post(`${api}/api/configurations`, { data: { ...base, ...wrong } })).status(), JSON.stringify(wrong)).toBe(400);
  }
  const bad = await (await request.post(`${api}/api/configurations`, { data: base })).json();
  const motors = await (await request.get(`${api}/api/motors/options?modelId=${good.pumpSize.model.id}`)).json();
  const tiny = motors.sort((a: { powerKw: string }, b: { powerKw: string }) => Number(a.powerKw) - Number(b.powerKw))[0];
  expect((await request.put(`${api}/api/configurations/${bad.id}`, { data: { motor_option_id: tiny.id, speed_rpm: 99999 } })).status()).toBe(400);
  expect((await request.put(`${api}/api/configurations/${bad.id}`, { data: { motor_option_id: tiny.id } })).ok()).toBeTruthy();

  // Every place on the pump page says the same
  await page.goto(`/projects/${projectId}/configure/${bad.id}?tab=compliance`);
  await expect(page.getByText(/The pump will cavitate/)).toBeVisible();
  await expect(page.getByText(/is too small/)).toBeVisible();
  const steps = page.getByRole('navigation', { name: 'Configuration steps' });
  await expect(steps.getByRole('button', { name: /^\D*Hydraulic \(to do\)/ })).toBeVisible();
  await expect(steps.getByRole('button', { name: /^\D*Motor \(to do\)/ })).toBeVisible();
  await expect(page.getByText(/^\d+ problems to fix$/)).toHaveCount(3);

  // The quote is held, on screen and on the server
  const quote = (await (await request.post(`${api}/api/quotes`, { data: { project_id: projectId } })).json()).quote;
  const refused = await request.post(`${api}/api/quotes/${quote.id}/issue`, { data: {} });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error).toContain('P-BAD');
  await page.goto(`/quotes/${quote.id}`);
  const held = page.getByRole('region', { name: 'Not ready to issue' });
  await expect(held).toContainText('P-BAD');
  await expect(held.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^issue revision 0$/i })).toBeDisabled();
  await held.getByRole('button', { name: /^Issue it anyway/ }).click();
  await held.getByLabel('Reason for issuing anyway').fill('Customer raises the sump level');
  await held.getByRole('button', { name: 'Issue anyway' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: /Issue/ }).click();
  await expect(page.getByText('Issued although a pump failed its checks: Customer raises the sump level')).toBeVisible();

  // Pumps on an issued quote stay; a won quote does not change
  expect((await request.delete(`${api}/api/configurations/${bad.id}`)).status()).toBe(409);
  expect((await request.put(`${api}/api/quotes/${quote.id}`, { data: { status: 'won' } })).ok()).toBeTruthy();
  expect((await request.put(`${api}/api/quotes/${quote.id}`, { data: { discount_pct: 50 } })).status()).toBe(409);
  expect((await request.delete(`${api}/api/quotes/${quote.id}/lines/${bad.id}`)).status()).toBe(409);
  const pack = await (await request.post(`${api}/api/quotes/${quote.id}/order-pack`, { data: {} })).json();
  expect((await (await request.get(`${api}/api/orders/${pack.id}`)).json()).snapshot.quote.lead_time).toMatch(/^\d+ weeks after order$/);
  await page.goto(`/quotes/${quote.id}`);
  await expect(page.getByText(/customer has ordered this quote/)).toBeVisible();
  await page.getByRole('heading', { name: 'Quote details' }).click();
  await expect(page.getByLabel('Customer', { exact: true })).toBeDisabled();
});

test('an amber flag shows in the search, does not stop the quote, and stays on the revision', async ({ page, request }) => {
  expect((await request.post(`${api}/api/price-books/sample`)).ok()).toBeTruthy();
  const projectId = await createProject(page, uniqueName('E2E guardrails'));
  await addPump(page);
  const id = page.url().match(/configure\/([0-9a-f-]{36})/)![1];
  const pump = await (await request.get(`${api}/api/configurations/${id}`)).json();
  const search = async (npsha_m: number) => (await (await request.post(`${api}/api/pumps/search`, {
    data: { duty: { flow_m3h: 150, head_m: 50, npsha_m, fluid_type: 'water' }, constraints: { vfd: false, certifications: [] } },
  })).json()).find((c: { pump_size_id: string }) => c.pump_size_id === pump.pumpSizeId);
  const npsh = (c: { guardrails: { key: string; level: string }[] }) => c.guardrails.find(g => g.key === 'npsh')!.level;
  const needs = (await search(20)).at_duty.npshr_m;
  // 1.2 times what the pump needs is amber, 1.05 times is red
  const amber = Math.round(needs * 1.2 * 100) / 100;
  expect([npsh(await search(20)), npsh(await search(amber)), npsh(await search(needs * 1.05))]).toEqual(['ok', 'amber', 'red']);

  await page.goto(`/projects/${projectId}/select`);
  await page.getByLabel(/^Flow/).fill('150');
  await page.getByLabel(/^Head/).fill('50');
  await page.getByLabel(/^NPSH available/).fill(String(amber));
  await page.getByRole('button', { name: /^search pumps$/i }).click();
  await expect(page.getByText(/The NPSH margin is small/).filter({ visible: true }).first()).toBeVisible();

  // Red is refused, amber goes through and is kept
  const quoteWith = async (tag_number: string, npsha_m: number) => {
    const made = await (await request.post(`${api}/api/configurations`, {
      data: { project_id: projectId, pump_size_id: pump.pumpSizeId, tag_number, duty_flow_m3h: 150, duty_head_m: 50, npsha_m, impeller_trim_mm: Number(pump.impellerTrimMm), speed_rpm: pump.speedRpm },
    })).json();
    return (await (await request.post(`${api}/api/quotes`, { data: { project_id: projectId, configuration_ids: [made.id] } })).json()).quote;
  };
  const held = await quoteWith('P-RED', Math.round(needs * 1.05 * 100) / 100);
  const refused = await request.post(`${api}/api/quotes/${held.id}/issue`, { data: {} });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error).toContain('The NPSH margin is too small');
  const quote = await quoteWith('P-AMBER', amber);
  await page.goto(`/quotes/${quote.id}`);
  await expect(page.getByText(/^\D*\d+ warnings? to review$/)).toBeVisible();
  await page.getByRole('button', { name: /^issue revision 0$/i }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: /Issue/ }).click();
  const record = page.locator('details', { hasText: 'Not shown to the customer' });
  await record.locator('summary').click();
  await expect(record.getByText(/The NPSH margin is small/)).toBeVisible();

  // The customer's link says nothing about it
  const share = await (await request.put(`${api}/api/quotes/${quote.id}/share`, { data: {} })).json();
  const token = share.customer_link?.token ?? share.token;
  expect(token).toBeTruthy();
  expect(await (await request.get(`${api}/api/public/quotes/${token}`)).text()).not.toContain('NPSH margin');
});
