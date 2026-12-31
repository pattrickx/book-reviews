const { test: base, expect: playwrightExpect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const expect = playwrightExpect.configure({ timeout: 3000 });
const BASE = process.env.LB_BASE;
const widths = [320, 360, 390, 768, 1024, 1240, 1440];
const item = { id:'a10-review', slug:'a10-review', book_title:'Livro de teste', book_author:'Autora', review_title:'Título da resenha', review_body:'Texto da resenha.', book_genre:'Ficção', reviewer_rating:4, book_year:2020, price_current:20, price_previous:30, created_at:'2025-01-01T00:00:00Z', status:'published' };
const evidenceRoot = process.env.A10_EVIDENCE ? path.resolve(process.env.A10_EVIDENCE) : null;

async function setupMocks(page) {
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname !== '127.0.0.1') return route.abort();
    if (u.pathname === '/api/auth/session') return route.fulfill({ status:200, json:{ authenticated:true, role:'admin' } });
    if (u.pathname === '/api/reviews/a10-review') return route.fulfill({ json:item });
    if (u.pathname === '/api/affiliate/extract') return route.fulfill({ json:{ status:'verified', product:{ name:'Livro extraído', book_author:'Autora', book_year:2020, book_genre:'Ficção', current_price:20, previous_price:30 } } });
    return route.continue();
  });
}

async function measure(page, variant, width, state, selector) {
  return page.evaluate(({variant,width,state,selector}) => {
    const all=selector?[...document.querySelectorAll(selector)]:[...document.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled,a[href]')];
    const visible=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    const targets=all.filter(visible).map(el=>{
      el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      const r=el.getBoundingClientRect(), left=Math.max(0,r.left),right=Math.min(innerWidth,r.right),top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom),w=Math.max(0,right-left),h=Math.max(0,bottom-top);
      const label=el.closest('label')||(el.id&&document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
      const points=[[left+w/2,top+h/2],[left+w/2,top+2],[left+w/2,bottom-2],[left+2,top+h/2],[right-2,top+h/2],...[.25,.75].flatMap(x=>[.25,.75].map(y=>[left+w*x,top+h*y]))].map(([x,y])=>{const hit=document.elementFromPoint(x,y);return {ok:!!hit&&(hit===el||el.contains(hit)||!!label&&(hit===label||label.contains(hit))||hit.getAttribute('aria-hidden')==='true'&&el.parentElement.contains(hit)),blocker:hit&&`${hit.tagName.toLowerCase()}#${hit.id}.${hit.className}`};});
      return {id:el.id||el.name||el.getAttribute('aria-label')||el.textContent.trim().slice(0,55)||el.tagName.toLowerCase(),tag:el.tagName.toLowerCase(),width:r.width,height:r.height,effectiveWidth:w,effectiveHeight:h,rect:{x:r.x,y:r.y,top:r.top,right:r.right,bottom:r.bottom},focused:document.activeElement===el,focusCovered:document.activeElement===el&&(()=>{const q=document.activeElement.getBoundingClientRect(),hit=document.elementFromPoint(Math.min(innerWidth-1,q.left+q.width/2),Math.min(innerHeight-1,q.top+q.height/2));return !(hit&&(hit===document.activeElement||document.activeElement.contains(hit)));})(),hasAssociatedLabel:!!label,hitTest:{points}};
    });
    return {variant,width,state,scroll:{scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth},targets};
  },{variant,width,state,selector});
}

for (const width of widths) {
  for (const variant of [
    {name:'new-rest',url:'/admin/reviews/new.html',mode:'new',state:'rest'},
    {name:'new-extraction',url:'/admin/reviews/new.html',mode:'new',state:'extraction'},
    {name:'edit-rest',url:'/admin/reviews/edit.html?book=a10-review',mode:'edit',state:'rest'},
    {name:'edit-extraction',url:'/admin/reviews/edit.html?book=a10-review',mode:'edit',state:'extraction'}
  ]) {
    base.describe(`${width}x844 ${variant.name}`, () => {
      base.use({viewport:{width,height:844},hasTouch:width<=768,isMobile:width<=768});
      base('targets, hit testing, focus, extraction undo and expanded cover', async ({page},testInfo) => {
        testInfo.setTimeout(30000);
        await setupMocks(page);
        let evidence;
        let undoEvidence;
        try {
          await page.goto(BASE+variant.url);
          await expect(page.locator('#form')).toBeVisible();
          if(width<=768) expect(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches)).toBe(true);
          let initialBookTitle;
          if(variant.state==='extraction') {
            initialBookTitle=await page.locator('#book_title').inputValue();
            await page.locator('#affiliate_url').fill('https://www.amazon.com.br/dp/B000000001?tag=livrinho-20');
            await page.locator('#buscar').click();
            await expect(page.locator('#busca-situacao')).toContainText(/verificad|encontrad|preench/i);
            await expect(page.locator('#book_title')).toHaveValue('Livro extraído');
            const undo=page.locator('#busca-desfazer');
            await expect(undo).toBeVisible();
            undoEvidence=await measure(page,variant.name,width,variant.state,'#busca-desfazer');
            expect(undoEvidence.targets, 'visible undo button measured').toHaveLength(1);
            expect(undoEvidence.scroll.scrollWidth,`horizontal overflow with undo visible ${width}px`).toBeLessThanOrEqual(undoEvidence.scroll.clientWidth);
            if(width<=768) {
              const t=undoEvidence.targets[0];
              expect(t.effectiveWidth,`undo width ${width}px`).toBeGreaterThanOrEqual(44);
              expect(t.effectiveHeight,`undo height ${width}px`).toBeGreaterThanOrEqual(44);
              expect(t.hitTest.points.every(point=>point.ok),`undo hit testing ${width}px`).toBe(true);
              expect(t.focusCovered,`undo obscured while focused ${width}px`).toBe(false);
            }
            await undo.click();
            await expect(page.locator('#book_title')).toHaveValue(initialBookTitle);
          }
          const coverToggle=page.locator('#capa-trocar');
          await expect(coverToggle).toBeVisible();
          await coverToggle.click();
          await expect(coverToggle).toHaveAttribute('aria-expanded','true');
          await expect(page.locator('#capa-campo')).toBeVisible();
          const focused=page.locator('#capa-trocar');
          await page.locator('body').click({position:{x:1,y:1}}).catch(()=>{});
          let reachedCoverToggle=false;
          for(let tab=0;tab<60;tab++) {
            await page.keyboard.press('Tab');
            if(await focused.evaluate(el=>document.activeElement===el)){reachedCoverToggle=true;break;}
          }
          expect(reachedCoverToggle,'Tab reaches the cover control').toBe(true);
          const focusEvidence=await focused.evaluate(el=>({focusVisible:el.matches(':focus-visible'),outline:getComputedStyle(el).outline,outlineStyle:getComputedStyle(el).outlineStyle,outlineWidth:getComputedStyle(el).outlineWidth,active:document.activeElement===el}));
          expect(focusEvidence.active).toBe(true);
          expect(focusEvidence.focusVisible).toBe(true);
          expect(focusEvidence.outlineStyle).not.toBe('none');
          expect(parseFloat(focusEvidence.outlineWidth)).toBeGreaterThan(0);
          if(width>768) expect(await focused.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(Math.min(innerWidth-1,r.left+r.width/2),Math.min(innerHeight-1,r.top+r.height/2));return !!hit&&(hit===el||el.contains(hit));}), 'focused cover button is unobscured').toBe(true);
          evidence=await measure(page,variant.name,width,variant.state);
          evidence.undo=undoEvidence;
          evidence.focus=focusEvidence;
          evidence.undoRestored=variant.state!=='extraction'||await page.locator('#book_title').inputValue()===initialBookTitle;
          evidence.coverExpanded=await coverToggle.getAttribute('aria-expanded');
          expect(evidence.scroll.scrollWidth,`horizontal overflow ${width}px`).toBeLessThanOrEqual(evidence.scroll.clientWidth);
          const problems=[];
          if(width<=768) for(const t of evidence.targets){
            if(t.effectiveWidth+0.01<44||t.effectiveHeight+0.01<44) problems.push(`${t.id}: ${t.effectiveWidth.toFixed(2)}x${t.effectiveHeight.toFixed(2)} <44`);
            if(!t.hitTest.points.every(point=>point.ok)) problems.push(`${t.id}: hit test ${JSON.stringify(t.hitTest.points)}`);
            if(t.focusCovered) problems.push(`${t.id}: focused element obscured`);
          }
          evidence.problems=problems;
          expect(problems,`target geometry and hit testing ${width}px ${variant.name}`).toEqual([]);
        } catch(error) {
          evidence={...(evidence||{}),variant:variant.name,width,state:variant.state,error:String(error),url:page.url()};
          throw error;
        } finally {
          if(evidenceRoot){const dir=path.join(evidenceRoot,`${width}`,variant.name);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'evidence.json'),JSON.stringify({collectedAt:new Date().toISOString(),...evidence},null,2)+'\n');}
        }
      });
    });
  }
}
