// Run from the repo root with: python -m http.server 8731
// then: node tools/design-audit/audit-tokens.mjs
// Needs playwright, which lives in us-grid-control-twin/app/node_modules.
import { chromium } from 'playwright';
const P = [
 ['02 SEC',   'http://localhost:8731/sec-xbrl-semantic-layer/app/dist/index.html'],
 ['03 Market','http://localhost:8731/sprint-03-market-settlement/app/index.html'],
 ['04 CMS',   'http://localhost:8731/sprint-04-cms-pricing/app/index.html'],
 ['05 Macro', 'http://localhost:8731/sprint-05-macro-treasury/app/index.html'],
];
const b = await chromium.launch({channel:'chrome'});
const rows = {};
for (const [id,url] of P) {
  const ctx = await b.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const pg = await ctx.newPage();
  await pg.goto(url,{waitUntil:'networkidle'});
  await pg.evaluate(()=>document.fonts.ready); await pg.waitForTimeout(800);
  rows[id] = await pg.evaluate(()=>{
    const px = v => v ? Math.round(parseFloat(v)*10)/10 : null;
    const f = e => { if(!e) return null; const c=getComputedStyle(e);
      return `${c.fontFamily.split(',')[0].replace(/['"]/g,'')} ${px(c.fontSize)}/${c.fontWeight}`; };
    const pick = (...sels) => { for(const s of sels){const e=document.querySelector(s); if(e) return e;} return null; };
    const r = {};
    const h1 = document.querySelector('h1');
    r.h1 = f(h1);
    if (h1){ const c=getComputedStyle(h1); r.h1_lh=px(c.lineHeight); r.h1_maxw=c.maxWidth; }
    const eb = pick('.eyebrow','.kicker','[class*=eyebrow]','[class*=kicker]');
    r.eyebrow = f(eb);
    if (eb) r.eyebrow_color = getComputedStyle(eb).color;
    const lede = pick('.lead','.subtitle','.lede');
    r.lede = f(lede);
    if (lede) r.lede_maxw = getComputedStyle(lede).maxWidth;
    r.body = f(document.body);
    const card = pick('.glass-card','.card','section.glass-card');
    if (card){ const c=getComputedStyle(card);
      r.card_radius=px(c.borderTopLeftRadius); r.card_pad=c.padding;
      r.card_bg=c.backgroundColor; r.card_border=c.borderTopWidth+' '+c.borderTopColor;
      r.card_shadow=c.boxShadow==='none'?'none':'yes'; }
    r.cardTitle = f(pick('.card-title','.section h2','h2'));
    r.kpiLabel  = f(pick('.kpi-label'));
    r.kpiValue  = f(pick('.kpi-val','.kpi-value'));
    r.th        = f(document.querySelector('th'));
    r.td        = f(document.querySelector('td'));
    const wrap = pick('.wrap','.container','main','.mx-auto');
    if (wrap){ const c=getComputedStyle(wrap); r.container_maxw=c.maxWidth; r.container_pad=c.paddingLeft; }
    const bar = pick('.topbar','header');
    if (bar) r.header_h = Math.round(bar.getBoundingClientRect().height);
    r.brand = f(pick('.brand','[class*=brand]'));
    r.navlink = f(document.querySelector('nav a'));
    r.footer = f(document.querySelector('footer'));
    r.pageBg = getComputedStyle(document.body).backgroundColor;
    // vertical rhythm: gap between the first two top-level sections
    const secs=[...document.querySelectorAll('section, .glass-card')].slice(0,3)
      .map(e=>Math.round(e.getBoundingClientRect().top));
    r.sectionTops = secs.join(',');
    return r;
  });
  await ctx.close();
}
await b.close();
const keys = [...new Set(Object.values(rows).flatMap(Object.keys))];
const ids = Object.keys(rows);
console.log('TOKEN'.padEnd(16) + ids.map(i=>i.padEnd(30)).join(''));
console.log('-'.repeat(16+30*ids.length));
for (const k of keys) {
  const vals = ids.map(i => String(rows[i][k] ?? '-'));
  const same = new Set(vals).size === 1;
  console.log((same?'  ':'* ') + k.padEnd(14) + vals.map(v=>v.slice(0,29).padEnd(30)).join(''));
}
console.log('\n* = differs across pages');
