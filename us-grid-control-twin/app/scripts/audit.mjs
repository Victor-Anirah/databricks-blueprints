/**
 * Use the app the way a person would, then report what actually happened.
 *
 * The point is not "does it build". A build passing tells you nothing about whether
 * a stranger can understand the screen. This drives the real UI in real Chrome:
 * loads it, waits for the 3D to settle, clicks the tabs, orbits the camera, drags
 * the what-if slider, and screenshots every step. It also records every console
 * error and every failed network request, because those are invisible to a build
 * and very visible to a visitor.
 *
 * Run:  node scripts/audit.mjs            (expects `npm run dev` on :5173)
 *       node scripts/audit.mjs --url http://localhost:4173
 */

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const urlArg = args.indexOf('--url');
const BASE = urlArg !== -1 ? args[urlArg + 1] : 'http://localhost:5173/';
const OUT = join(process.cwd(), 'audit-shots');
mkdirSync(OUT, { recursive: true });

const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
const steps = [];
let whatIfValue = null;
let abortedTiles = 0;
let whatIfShowsImpact = false;

const settle = (page, ms = 1400) => page.waitForTimeout(ms);

async function shot(page, name, note) {
  const file = join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  steps.push({ name, note, file });
  console.log(`  [shot] ${name} — ${note}`);
}

/** Click by visible text, reporting honestly when the control cannot be found. */
async function clickText(page, text) {
  const el = page.getByText(text, { exact: false }).first();
  if ((await el.count()) === 0) {
    steps.push({ name: `click:${text}`, note: 'CONTROL NOT FOUND', file: null });
    console.log(`  [MISS] no control matching "${text}"`);
    return false;
  }
  await el.click({ timeout: 4000 }).catch((e) => {
    console.log(`  [MISS] "${text}" not clickable: ${e.message.split('\n')[0]}`);
  });
  return true;
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });

page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('requestfailed', (r) => {
  // A flyTo cancels in-flight tile requests by design; logging those as failures buries
  // the ones that matter. Count them separately rather than hiding them entirely.
  const url = r.url();
  const err = r.failure()?.errorText || '';
  const isTile =
    /\.pbf($|\?)/.test(url) ||
    /\/tile\/\d+\/\d+\/\d+/.test(url) ||
    /terrarium\/.*\.png($|\?)/.test(url);
  if (err.includes('ERR_ABORTED') && isTile) {
    abortedTiles += 1;
    return;
  }
  failedRequests.push(`${url} :: ${err}`);
});

console.log(`Auditing ${BASE}`);
const t0 = Date.now();
await page.goto(BASE, { waitUntil: 'load', timeout: 30000 });

// A visitor judges the first frame. Measure how long until there is anything to look at.
await page.waitForSelector('canvas', { timeout: 20000 }).catch(() => {
  console.log('  [MISS] no <canvas> appeared: the 3D view never mounted');
});
const canvasMs = Date.now() - t0;
await settle(page, 2600);
await shot(page, '00-intro', 'what a stranger sees in the first second');

// A real visitor must get past the intro before they can touch anything.
let introDismissed = false;
const cta = page.getByRole('button', { name: /explore the grid/i }).first();
if ((await cta.count()) > 0) {
  await cta.click();
  introDismissed = true;
  await settle(page, 900);
} else {
  console.log('  [MISS] no "Explore the grid" button: the intro cannot be dismissed');
}
await shot(page, '01-first-view', `landing view after intro, canvas present after ${canvasMs}ms`);

// Does the page say anywhere what this is and whether the data is real?
const bodyText = await page.innerText('body').catch(() => '');
const mentionsEIA = /EIA/i.test(bodyText);
const mentionsLive = /live|real|actual/i.test(bodyText);

// Orbit the camera the way a person does: press, drag, release.
const box = await page.locator('canvas').first().boundingBox();
if (box) {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(cx - i * 16, cy - i * 4);
  await page.mouse.up();
  await settle(page);
  await shot(page, '02-orbited', 'after dragging to orbit the model');

  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -420);
  await settle(page);
  await shot(page, '03-zoomed', 'after scrolling to zoom in');
}

for (const tab of ['Analytics 3D', 'Executive Report', 'City Map', 'Semantic SQL', 'Live 3D']) {
  const found = await clickText(page, tab);
  if (found) {
    await settle(page, tab === 'City Map' ? 6500 : 1400);
    await shot(page, `04-tab-${tab.toLowerCase().replace(/\s+/g, '-')}`, `after clicking the "${tab}" tab`);
  }
}

// Return to the 3D tab first. An earlier version tested the slider while the app was
// still on the Report tab, where the what-if panel is unmounted, then reported "no
// slider found". That was the harness lying about the app, which is worse than no test.
// Clicking "Semantic SQL" in the tab loop leaves a modal open that swallows the next
// click, so the app never gets back to the 3D tab and the what-if panel stays unmounted.
await page.keyboard.press('Escape');
await settle(page, 400);
const liveTab = page.getByRole('button', { name: 'Live 3D' }).first();
if ((await liveTab.count()) > 0) await liveTab.click().catch(() => {});
await settle(page, 900);

// The what-if control: the thing the whole "test a decision" idea rests on.
const slider = page.locator('#ai-load-slider, input[type=range]').first();
if ((await slider.count()) > 0) {
  const sb = await slider.boundingBox();
  if (sb) {
    await page.mouse.move(sb.x + sb.width * 0.1, sb.y + sb.height / 2);
    await page.mouse.down();
    await page.mouse.move(sb.x + sb.width * 0.8, sb.y + sb.height / 2, { steps: 10 });
    await page.mouse.up();
    await settle(page);
    const after = await slider.inputValue().catch(() => null);
    const impact = await page
      .getByText(/GW/)
      .allInnerTexts()
      .catch(() => []);
    console.log(`  [whatif] slider value now ${after}`);
    steps.push({ name: 'whatif-value', note: `slider=${after}`, file: null });
    whatIfValue = after;
    whatIfShowsImpact = impact.some((s) => /\+\s*[1-9]/.test(s));
    await shot(page, '05-whatif', `after dragging AI load to ${after} GW`);
  }
} else {
  steps.push({ name: 'whatif', note: 'NO RANGE INPUT FOUND', file: null });
  console.log('  [MISS] no <input type=range>: the what-if control is not a slider');
}

// Drill into a city the way the copy tells a visitor to, and confirm buildings appear.
const mapTab = page.getByRole('button', { name: 'City Map' }).first();
if ((await mapTab.count()) > 0) {
  await mapTab.click().catch(() => {});
  await settle(page, 5000);
  const houston = page.getByRole('button', { name: 'Houston' }).first();
  if ((await houston.count()) > 0) {
    await houston.click();
    await settle(page, 6000);
    await shot(page, '07-city-map', 'Houston on the vector basemap');

    // Satellite and terrain are the whole point of "make it look real": prove they load.
    for (const mode of ['Satellite', 'Terrain']) {
      const btn = page.getByRole('button', { name: mode, exact: true }).first();
      if ((await btn.count()) === 0) {
        console.log(`  [MISS] no "${mode}" basemap button`);
        continue;
      }
      await btn.click();
      await settle(page, 7000);
      await shot(page, `08-city-${mode.toLowerCase()}`, `Houston with the ${mode} basemap`);
    }

    // Fly somewhere with real relief and click a plant, so the detail card and its
    // live operator readout are exercised rather than assumed.
    const denver = page.getByRole('button', { name: 'Denver', exact: true }).first();
    if ((await denver.count()) > 0) {
      await denver.click();
      await settle(page, 7000);
      await shot(page, '10-denver-terrain', 'Denver on terrain, where relief is visible');
    }
    const q = page.getByPlaceholder(/plant, county or state/i).first();
    if ((await q.count()) > 0) {
      await q.fill('Comanche');
      await settle(page, 1200);
      const firstHit = page.locator('button:has-text("MW")').first();
      if ((await firstHit.count()) > 0) {
        await firstHit.click();
        await settle(page, 5000);
        await shot(page, '11-plant-card', 'a real plant selected, with its operator state');
      } else {
        console.log('  [MISS] plant search returned no results for "Comanche"');
      }
    }

    // And a state-level look, which is where terrain relief actually shows.
    await page.mouse.move(800, 500);
    await page.mouse.wheel(0, 500);
    await settle(page, 6000);
    await shot(page, '09-state-terrain', 'zoomed out to state level on terrain');
  } else {
    console.log('  [MISS] no Houston shortcut on the map');
  }
  const liveAgain = page.getByRole('button', { name: 'Live 3D' }).first();
  if ((await liveAgain.count()) > 0) await liveAgain.click().catch(() => {});
  await settle(page, 800);
}

await clickText(page, 'Semantic');
await settle(page);
await shot(page, '06-semantic', 'after opening the semantic layer view');

const report = {
  url: BASE,
  auditedAt: new Date().toISOString(),
  timeToCanvasMs: canvasMs,
  introDismissed,
  whatIfValue,
  whatIfShowsImpact,
  saysItUsesEIA: mentionsEIA,
  saysDataIsLive: mentionsLive,
  consoleErrors,
  pageErrors,
  failedRequests,
  abortedTiles,
  steps
};
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));

console.log('\n--- AUDIT SUMMARY ---');
console.log(`time to canvas      : ${canvasMs}ms`);
console.log(`page mentions EIA   : ${mentionsEIA}`);
console.log(`page claims live    : ${mentionsLive}`);
console.log(`intro dismissable   : ${introDismissed}`);
console.log(`what-if slider      : ${whatIfValue === null ? 'NOT DRIVEN' : whatIfValue + ' GW'}`);
console.log(`console errors      : ${consoleErrors.length}`);
consoleErrors.slice(0, 8).forEach((e) => console.log(`   ! ${e.slice(0, 160)}`));
console.log(`uncaught exceptions : ${pageErrors.length}`);
pageErrors.slice(0, 5).forEach((e) => console.log(`   ! ${e.slice(0, 160)}`));
console.log(`failed requests     : ${failedRequests.length}`);
console.log(`aborted map tiles   : ${abortedTiles} (expected during flyTo)`);
failedRequests.slice(0, 5).forEach((e) => console.log(`   ! ${e.slice(0, 160)}`));
console.log(`screenshots         : ${steps.filter((s) => s.file).length} in ${OUT}`);

await browser.close();
