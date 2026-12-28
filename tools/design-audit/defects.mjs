// Run from the repo root with: python -m http.server 8731
// then: node tools/design-audit/defects.mjs
// Needs playwright, which lives in us-grid-control-twin/app/node_modules.
import { chromium } from 'playwright';
const P=[['02','http://localhost:8731/sec-xbrl-semantic-layer/app/dist/index.html'],
         ['03','http://localhost:8731/sprint-03-market-settlement/app/index.html'],
         ['04','http://localhost:8731/sprint-04-cms-pricing/app/index.html'],
         ['05','http://localhost:8731/sprint-05-macro-treasury/app/index.html']];
const b=await chromium.launch({channel:'chrome'});
let bad=0;
for(const [id,url] of P){
 for(const [vn,w,h] of [['desktop',1440,1000],['phone',390,844]]){
  const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:1});
  const pg=await ctx.newPage(); const errs=[],fails=[];
  pg.on('console',m=>m.type()==='error'&&errs.push(m.text()));
  pg.on('requestfailed',r=>fails.push(r.url()));
  await pg.goto(url,{waitUntil:'networkidle'});
  await pg.evaluate(()=>document.fonts.ready); await pg.waitForTimeout(900);
  const r=await pg.evaluate(()=>{
   const o={};
   o.overflowX = document.documentElement.scrollWidth - window.innerWidth;
   // any element sticking out past the viewport
   o.wideEls = [...document.querySelectorAll('*')].filter(e=>{
     const b=e.getBoundingClientRect();
     if (b.width<=0 || b.right <= window.innerWidth + 2) return false;
     for (let n=e.parentElement; n; n=n.parentElement) {
       const c=getComputedStyle(n);
       if (c.overflowX==='auto'||c.overflowX==='scroll') return false;  // lives in a scroller
     }
     return true;
   }).slice(0,3).map(e=>(e.className.toString()||e.tagName).slice(0,26));
   // text below the legibility floor
   const small = {};
   document.querySelectorAll('*').forEach(e=>{
     if(e.children.length || !e.textContent.trim()) return;
     const fs = parseFloat(getComputedStyle(e).fontSize);
     if (fs && fs < 12.5) small[fs] = (small[fs]||0)+1;
   });
   o.belowFloor = small;
   // fonts actually resolving
   const fam = s => { const e=document.querySelector(s); return e?getComputedStyle(e).fontFamily.split(',')[0].replace(/['"]/g,''):null; };
   o.body = fam('body'); o.h1 = fam('h1');
   // any leftover glass
   o.shadows = [...document.querySelectorAll('*')].filter(e=>{
     const c=getComputedStyle(e); const b=e.getBoundingClientRect();
     if (!(b.width>300 && c.boxShadow!=='none')) return false;
     if (c.position==='fixed'||c.position==='absolute') return false;   // a layer on top
     if (/inset/.test(c.boxShadow) && /0px 0px 0px/.test(c.boxShadow)) return false; // a ring, not elevation
     return true;
   }).length;
   o.blur = [...document.querySelectorAll('*')].filter(e=>getComputedStyle(e).backdropFilter!=='none').length;
   return o;
  });
  const ok = r.overflowX<=0 && r.wideEls.length===0 && Object.keys(r.belowFloor).length===0
          && errs.length===0 && fails.length===0 && r.body==='Tinos' && r.h1==='Gelasio'
          && r.shadows===0 && r.blur===0;
  if(!ok) bad++;
  console.log(`${ok?'PASS':'FAIL'} ${id} ${vn.padEnd(7)} overflow=${r.overflowX} wide=${r.wideEls.length} tiny=${JSON.stringify(r.belowFloor)} shadows=${r.shadows} blur=${r.blur} errs=${errs.length} fails=${fails.length}`);
  if(r.wideEls.length) console.log('    wide:',r.wideEls.join(' | '));
  errs.slice(0,2).forEach(e=>console.log('    ERR '+e.slice(0,100)));
  await ctx.close();
 }}
console.log(bad===0?'\nALL 8 PASS':`\n${bad} FAILED`);
await b.close();
