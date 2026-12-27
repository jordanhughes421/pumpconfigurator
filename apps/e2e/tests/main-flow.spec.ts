// The path a sales engineer takes most days: duty point, pick a pump, configure it,
// then the data sheet, the bill of materials and a quote.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

test.describe.configure({ mode: 'serial' });

let projectUrl = '';
let configUrl = '';
const projectName = uniqueName('E2E main flow');

test('duty point to ranked pumps to a configured pump', async ({ page }) => {
  await createProject(page, projectName);
  projectUrl = page.url();

  await page.getByRole('button', { name: /^add (pump|the first pump)$/i }).first().click();
  await page.getByLabel(/^Flow/).fill('100');
  await page.getByLabel(/^Head/).fill('50');
  // Search limited to pump types and a nominal speed; the Simple view folds the type buttons away
  await page.getByRole('button', { name: 'Choose', exact: true }).click();
  await page.getByRole('button', { name: 'OH1', exact: true }).click();
  await page.getByRole('button', { name: 'OH2', exact: true }).click();
  // A speed that is not in the list can be typed
  await page.getByLabel('Speed', { exact: true }).selectOption('other');
  await page.getByLabel('Speed (rpm)').fill('1800');
  // Enter in a field runs the search
  await page.getByLabel(/^Head/).press('Enter');

  // Ranked results with values at the duty point
  await expect(page.getByText(/\d+ pumps? for 100\.0 m³\/h at 50\.0 m/)).toBeVisible();
  const rows = page.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'Select', exact: true }) });
  expect(await rows.count()).toBeGreaterThan(0);
  const scores = await page.getByRole('button', { name: /^Score \d+/ }).evaluateAll(els => els.map(e => Number(e.textContent)));
  expect(scores.length).toBeGreaterThan(0);

  // The score explains itself
  await page.getByRole('button', { name: /^Score \d+/ }).first().click();
  await expect(page.getByText('Base score').filter({ visible: true }).first()).toBeVisible();

  await rows.first().getByRole('button', { name: 'Select', exact: true }).click();
  await page.waitForURL(/\/configure\/[0-9a-f-]{36}/);
  configUrl = page.url().split('?')[0];

  // Hydraulic step: chart, trim and performance at duty
  await expect(page.getByRole('img', { name: /Pump performance curves/ })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Impeller trim diameter' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /at duty flow \(100\.0 m³\/h\)/i })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hydraulic (done)' })).toBeVisible();
});

test('trim slider moves the curve and the head at duty', async ({ page }) => {
  await page.goto(configUrl);
  const slider = page.getByRole('slider', { name: 'Impeller trim diameter' });
  await expect(slider).toBeVisible();
  const chart = page.getByRole('img', { name: /Pump performance curves/ });
  const before = await chart.getAttribute('aria-label');
  const max = await slider.getAttribute('max');
  await slider.fill(max!);
  await expect(chart).not.toHaveAttribute('aria-label', before!);
  await page.getByRole('button', { name: /^auto trim$/i }).click();
  await expect(chart).toHaveAttribute('aria-label', before!);
  // The slider's own save, still waiting when Auto trim was pressed, must not win
  await page.waitForTimeout(800);
  await page.reload();
  await expect(chart).toHaveAttribute('aria-label', before!);

  // Nor may a slider position that was already saved come back after Auto trim
  const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/api/configurations/'));
  await slider.fill(max!);
  await saved;
  await page.getByRole('button', { name: /^auto trim$/i }).click();
  await expect(chart).toHaveAttribute('aria-label', before!);
  await page.waitForTimeout(800);
  await page.reload();
  await expect(chart).toHaveAttribute('aria-label', before!);
});

test('materials, motor and baseplate are chosen and kept', async ({ page }) => {
  await page.goto(`${configUrl}?tab=materials`);
  await page.getByRole('combobox', { name: 'Type' }).nth(0).selectOption({ label: 'Single Mechanical' });
  // The Simple view keeps coupling, lubrication and the parts behind one button
  await page.getByRole('button', { name: /^Customize part by part/ }).click();
  await page.getByRole('combobox', { name: 'Type' }).nth(1).selectOption({ label: 'Flexible Disc' });
  await page.getByRole('combobox', { name: 'Type' }).nth(2).selectOption({ label: 'Grease Lubricated' });
  await expect(page.getByText(/\d+ of \d+ components have a material/)).toBeVisible();
  // Each step carries what was chosen in it
  const steps = page.getByRole('navigation', { name: 'Configuration steps' });
  await expect(steps.getByRole('button', { name: /^Materials/ })).not.toContainText('Not chosen');

  await page.getByRole('button', { name: /^Motor \(/ }).click();
  await page.getByRole('button', { name: /^Use recommended:/ }).click();
  await expect(steps.getByRole('button', { name: /^Motor/ })).not.toContainText('Not chosen');

  // A variable speed drive, sized on the motor's full load current
  const drive = page.getByRole('region', { name: 'Variable speed drive' });
  await expect(drive.getByText('None. The pump runs at a fixed speed.')).toBeVisible();
  await drive.getByRole('button', { name: 'Add a drive' }).click();
  await expect(drive.getByText('Full load current', { exact: true })).toBeVisible();
  await expect(drive.getByRole('button', { name: 'No drive, selected' })).toBeVisible();
  await drive.getByRole('button', { name: /^Use recommended drive/ }).click();
  await expect(steps.getByRole('button', { name: /^Motor/ })).toContainText('with drive');
  await expect(drive.getByRole('button', { name: 'Change drive' })).toBeVisible();

  await page.getByRole('button', { name: /^Baseplate \(/ }).click();
  await page.getByRole('button', { name: /^Fabricated steel/ }).click();
  await expect(steps.getByRole('button', { name: /^Baseplate/ })).not.toContainText('Not chosen');

  await page.getByRole('button', { name: /^Compliance \(/ }).click();
  await expect(page.getByText(/^(No problems|\d+ problems? to fix)/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /^configuration summary$/i })).toBeVisible();

  // Everything was saved: a fresh load shows the same choices
  await page.reload();
  await expect(steps.getByRole('button', { name: /^Materials/ })).not.toContainText('Not chosen');
  await expect(steps.getByRole('button', { name: /^Motor/ })).toContainText('with drive');
  await expect(steps.getByRole('button', { name: /^Baseplate/ })).not.toContainText('Not chosen');
});

test('data sheet shows the configured pump', async ({ page }) => {
  await page.goto(configUrl);
  const pumpPages = page.getByRole('navigation', { name: 'Pages for this pump' });
  await pumpPages.getByRole('link', { name: 'Data sheet' }).click();
  const sheet = page.getByRole('article');
  await expect(sheet.getByText('Pump data sheet').first()).toBeVisible();
  await expect(sheet.getByText(projectName).first()).toBeVisible();
  await expect(sheet.getByRole('heading', { name: /^duty conditions$/i })).toBeVisible();
  await expect(sheet).toContainText('100.0 m³/h');
  await expect(sheet).toContainText('50.0 m');
  await expect(sheet).toContainText('Single Mechanical');
  await expect(sheet.getByText('No motor selected.')).toHaveCount(0);
  await expect(sheet).toContainText(/Variable speed drive .*SD-/);
  await expect(sheet).toContainText('Full load current');
  await expect(sheet.getByRole('heading', { name: /^materials of construction$/i })).toBeVisible();
  await expect(sheet.getByRole('img', { name: /Pump performance curves/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /print or save as pdf/i })).toBeVisible();

  // Linked onward to the BOM and back to the configuration
  await pumpPages.getByRole('link', { name: 'Bill of materials' }).click();
  await expect(page.getByRole('article').getByText('Bill of materials').first()).toBeVisible();
  await expect(pumpPages.getByRole('link', { name: 'Bill of materials' })).toHaveAttribute('aria-current', 'page');
  await pumpPages.getByRole('link', { name: 'Configure' }).click();
  await expect(page).toHaveURL(new RegExp(`${configUrl.split('/configure/')[1]}(\\?.*)?$`));
  await expect(page.getByRole('img', { name: /Pump performance curves/ })).toBeVisible();
});

test('bill of materials lists the parts and downloads as CSV', async ({ page }) => {
  await page.goto(`${configUrl}/bom`);
  const sheet = page.getByRole('article');
  await expect(sheet.getByRole('columnheader', { name: 'Description' })).toBeVisible();
  await expect(sheet.getByRole('cell', { name: 'Impeller', exact: true })).toBeVisible();
  expect(await sheet.locator('tbody tr').count()).toBeGreaterThan(5);
  await expect(sheet.getByText('Variable speed drive', { exact: true })).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /download csv/i }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
});

test('system page runs the pump in parallel at variable speed and the data sheet shows it', async ({ page }) => {
  await page.goto(configUrl);
  const pumpPages = page.getByRole('navigation', { name: 'Pages for this pump' });
  await pumpPages.getByRole('button', { name: /More/ }).click();
  await page.getByRole('menu', { name: 'More pages for this pump' }).getByRole('menuitem', { name: 'System' }).click();
  const sheet = page.getByRole('article');
  await expect(sheet.getByText('System analysis').first()).toBeVisible();
  // Before anything is typed: one pump on an assumed system through the duty point
  await expect(page.getByText(/Nothing is saved yet/)).toBeVisible();
  await expect(sheet.getByRole('img', { name: /System curve and pump curves/ })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: /^operating point, at full speed$/i })).toBeVisible();

  // Two pumps in parallel: the design flow doubles and each number of pumps running gets a row
  await page.getByRole('group', { name: 'Arrangement' }).getByRole('button', { name: 'In parallel' }).click();
  await expect(page.getByText(/Saved with this pump/)).toBeVisible();
  await expect(sheet.getByRole('heading', { name: /^pumps running, at full speed$/i })).toBeVisible();
  await expect(sheet.getByRole('cell', { name: '1 of 2' })).toBeVisible();
  await expect(sheet.getByRole('cell', { name: '2 of 2' })).toBeVisible();
  await expect(sheet).toContainText('2 pumps in parallel');
  await expect(page.getByLabel(/^Friction loss at 200 m³\/h/)).toBeVisible();

  // A typed static head is saved on leaving the field
  const staticHead = page.getByLabel(/^Static head \(m\)/);
  await staticHead.fill('30');
  await staticHead.blur();
  await expect(sheet.getByText('30.0 m').first()).toBeVisible();

  await page.getByRole('checkbox', { name: 'Variable speed' }).check();
  await expect(sheet.getByRole('heading', { name: /^variable speed, 2 pumps running$/i })).toBeVisible();
  await expect(sheet.getByRole('cell', { name: /^90 %, \d+ rpm$/ })).toBeVisible();

  // Kept after a reload, shown on the Hydraulic step and printed on the data sheet
  await page.reload();
  await expect(sheet).toContainText('2 pumps in parallel');
  await pumpPages.getByRole('link', { name: 'Configure' }).click();
  await expect(page.getByRole('checkbox', { name: 'System curve' })).toBeChecked();
  await expect(page.getByText(/2 pumps in parallel: the chart shows one pump/)).toBeVisible();
  await pumpPages.getByRole('link', { name: 'Data sheet' }).click();
  const dataSheet = page.getByRole('article');
  await expect(dataSheet.getByRole('heading', { name: /^system$/i })).toBeVisible();
  await expect(dataSheet).toContainText('2 pumps in parallel, variable speed');
});

test('quote gathers the pump, takes a quantity and is issued as revision 0', async ({ page }) => {
  await page.goto(projectUrl);
  await page.getByRole('button', { name: /^new quote$/i }).click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}/);
  const quote = page.getByRole('article');
  await expect(quote.getByText('Quotation').first()).toBeVisible();
  await expect(quote.getByText(projectName).first()).toBeVisible();
  await expect(quote.getByText('Draft. Not issued yet.')).toBeVisible();

  await page.getByLabel('Customer', { exact: true }).fill('Acme Water');
  await page.getByLabel('Customer', { exact: true }).blur();
  await expect(quote.getByText('Acme Water').first()).toBeVisible();

  const qty = quote.getByRole('spinbutton', { name: /^Quantity of/ });
  await qty.fill('3');
  await qty.blur();

  await page.getByRole('button', { name: /^issue revision 0$/i }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: /Issue/ }).click();
  await expect(page.getByRole('combobox', { name: 'Showing' })).toContainText('Revision 0');

  // The quote is listed on the project and in the quote list
  await page.goto(projectUrl);
  await expect(page.getByRole('heading', { name: /^quotes \(1\)$/i })).toBeVisible();
  await page.goto('/quotes');
  await expect(page.getByText(projectName).first()).toBeVisible();
});

test('add to quote from the pump pages, and the Simple view of materials', async ({ page }) => {
  await page.goto(`${configUrl}/datasheet`);
  await page.getByRole('button', { name: 'Add to quote' }).click();
  const menu = page.getByRole('menu', { name: 'Add this pump to a quote' });
  // The quote issued above already holds this pump
  await expect(menu.getByRole('menuitem').filter({ hasText: 'this pump is on it' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'New quote with this pump' }).click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}/);
  await expect(page.getByRole('article').getByText('Draft. Not issued yet.')).toBeVisible();
  await expect(page.getByRole('article').getByRole('spinbutton', { name: /^Quantity of/ })).toHaveCount(1);

  // Simple view: the construction is one choice and the part-by-part list folds away
  await page.evaluate(() => localStorage.setItem('magnum-opus.view', 'sales'));
  await page.goto(`${configUrl}?tab=materials`);
  await expect(page.getByRole('heading', { name: 'Construction', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Validate materials' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Customize part by part/ }).click();
  await expect(page.getByRole('button', { name: 'Validate materials' })).toBeVisible();
  await page.evaluate(() => localStorage.setItem('magnum-opus.view', 'engineering'));
});
