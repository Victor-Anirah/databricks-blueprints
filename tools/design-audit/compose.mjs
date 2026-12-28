// Run from the repo root with: python -m http.server 8731
// then: node tools/design-audit/compose.mjs
// Needs playwright, which lives in us-grid-control-twin/app/node_modules.
import { chromium } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';
fs.mkdirSync(path.join(os.tmpdir(), 'blueprints-design-audit'), { recursive: true });
const OUT = process.env.OUT_DIR || path.join(os.tmpdir(), 'blueprints-design-audit');
const P=[['02 SEC','http://localhost:8731/sec-xbrl-semantic-layer/app/dist/index.html'],
         ['03 Market','http://localhost:8731/sprint-03-market-settlement/app/index.html'],
         ['04 CMS','http://localhost:8731/sprint-04-cms-pricing/app/index.html'],
         ['05 Macro','http://localhost:8731/sprint-05-macro-treasury/app/index.html']];
const b=await chromium.launch({channel:'chrome'});
const shots={desktop:[],phone:[]};
for(const [id,url] of P){
 for(const [vn,w,h] of [['desktop',1440,1150],['phone',390,900]]){
  const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:1});
  const pg=await ctx.newPage();
  await pg.goto(url,{waitUntil:'networkidle'});
  await pg.evaluate(()=>document.fonts.ready); await pg.waitForTimeout(900);
  const buf=await pg.screenshot();
  shots[vn].push([id, 'data:image/png;base64,'+buf.toString('base64')]);
  await ctx.close();
 }}
for(const vn of ['desktop','phone']){
  const W = vn==='desktop'?1440:390;
  const html = `<html><body style="margin:0;background:#2b2b2b;font:600 22px Arial;color:#fff">
   <div style="display:flex;gap:18px;padding:18px">
   ${shots[vn].map(([id,src])=>`<div><div style="padding:6px 0">${id}</div>
     <img src="${src}" style="width:${W}px;display:block;border:2px solid #555"></div>`).join('')}
   </div></body></html>`;
  const ctx=await b.newContext({viewport:{width:(W+20)*4+60, height: vn==='desktop'?1230:980}, deviceScaleFactor: vn==='desktop'?0.5:1});
  const pg=await ctx.newPage();
  await pg.setContent(html,{waitUntil:'networkidle'});
  await pg.waitForTimeout(500);
  await pg.screenshot({path:`${OUT}/COMPOSITE-${vn}.png`,fullPage:true});
  await ctx.close();
  console.log('wrote COMPOSITE-'+vn+'.png');
}
await b.close();
