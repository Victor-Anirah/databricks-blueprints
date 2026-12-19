/**
 * Does the City Map actually work in the PRODUCTION build?
 *
 * This exists because of a bug that a green build hid completely: MapLibre loads
 * its tile-parsing worker by URL, that URL did not survive bundling, and the map
 * rendered "Map tiles unavailable" while `npm run build` reported success and the
 * dev server looked fine. Nothing but driving the built app catches that.
 *
 * It also checks the three things that make the map feel alive rather than
 * printed: the timeline is reachable from the map tab, the clock chip reads the
 * hour, and scrubbing moves it.
 *
 * Run against a PREVIEW of the build, not the dev server:
 *   npm run build && npx vite preview --port 4173
 *   node scripts/audit-map.mjs ./audit-shots
 */
import { chromium } from 'playwright';
const OUT = process.argv[2] || './audit-shots';
const errs = [];
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
p.on('pageerror', e => errs.push('UNCAUGHT ' + e.message.slice(0, 160)));

const BASE = process.env.AUDIT_URL || 'http://localhost:4173/';
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
// Dismiss the intro the way a visitor does.
// TopBar is also z-40, so counting that class never proves the modal closed.
// Ask about the modal's own button.
const cta0 = p.getByRole('button', { name: /explore the grid/i }).first();
await cta0.waitFor({ state: 'visible', timeout: 15000 });
await p.keyboard.press('Escape');
await p.waitForTimeout(700);
const escWorks = !(await cta0.isVisible().catch(() => false));
if (!escWorks) {
  const cta = p.getByRole('button', { name: /explore the grid/i }).first();
  await cta.waitFor({ state: 'visible', timeout: 15000 });
  await cta.click();
}
await p.waitForTimeout(1200);

await p.getByText('City Map', { exact: false }).first().click();
await p.waitForTimeout(1500);
const aliveAfterTab = await p.evaluate(() => document.getElementById('root')?.children.length || 0);
await p.waitForTimeout(7000);                       // tiles + plants.json
await p.screenshot({ path: `${OUT}/01-map-opened.png` });

// Is the transport actually on the map tab now?
const hasTimeline = await p.locator('footer').count();
// Read the clock chip.
const readChip = () => p.evaluate(() => {
  const el = [...document.querySelectorAll('div')]
    .find(d => /Operator level/i.test(d.textContent || '') && d.textContent.length < 220);
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
});
const chipA = await readChip();

// Scrub to a different hour by dragging the timeline, as a person would.
const fp = await p.locator('footer').first().boundingBox().catch(() => null);
if (fp) {
  await p.mouse.click(fp.x + fp.width * 0.30, fp.y + fp.height * 0.52);
  await p.waitForTimeout(1500);
}
await p.screenshot({ path: `${OUT}/02-map-scrubbed.png` });
const chipB = await readChip();

// Press play and let it run.
await p.locator('footer button').first().click({ timeout: 5000 }).catch(() => {});
await p.waitForTimeout(4000);
await p.screenshot({ path: `${OUT}/03-map-playing.png` });
const chipC = await readChip();

console.log(JSON.stringify({
  introClosesOnEscape: escWorks,
  rootChildrenAfterMapTab: aliveAfterTab,
  footerPresentOnMap: hasTimeline > 0,
  chipA, chipB, chipC,
  chipChangedOnScrub: chipA !== chipB,
  chipChangedOnPlay: chipB !== chipC,
  consoleErrors: errs
}, null, 2));
await b.close();
