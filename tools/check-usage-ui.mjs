// Synthetic fixtures only: no test values are written to the user's ledger.
import {readFile,mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const repo=join(dirname(fileURLToPath(import.meta.url)),'..'),files=['compat/i18n.cjs','compat/theme.cjs','compat/inline-widget.cjs','compat/usage-ui.cjs'];
const ide=process.argv.includes('--ide');
const sources=await Promise.all(files.map(f=>readFile(join(repo,f),'utf8')));
const extract=s=>s.slice(s.indexOf('module.exports = ')+17).trim().replace(/;$/,'');
const surface=ide?await readFile(join(repo,'ide/surface.cjs'),'utf8'):null;
const models=['Gemini 3.8 Flash','Gemini 3.8 Pro','Claude Sonnet','Claude Opus','GPT 5.4'];
const days=Array.from({length:120},(_,i)=>{const d=new Date('2026-06-14T00:00:00Z');d.setUTCDate(d.getUTCDate()+i);return {date:d.toISOString().slice(0,10),models:Object.fromEntries(models.map((m,j)=>{const n=(i*17+j*3)%11*1200;return [m,{uncached:n,cacheRead:n*2,cacheWrite:0,output:n,total:n*4,requests:n?1:0}];}))};});
days.unshift({date:'2024-11-01',models:{[models[0]]:{uncached:100,cacheRead:0,cacheWrite:0,output:20,total:120,requests:1}}});
const fixture={accountKey:'fixture',today:'2026-10-11',timeZone:'Asia/Shanghai',models,days,todayTokens:45000,weekTokens:400000,monthTokens:700000,totalTokens:6000000,requests:500,firstDate:days[0].date,syncing:false,unknownRequests:0,partialRequests:0,unreadableFiles:0};
const html=`<!doctype html><html><head><meta charset="utf-8">${ide?`<meta http-equiv="Content-Security-Policy" content="script-src 'unsafe-inline'; style-src 'unsafe-inline'; require-trusted-types-for 'script'; trusted-types 'none'">`:''}<style>body{margin:0;background:#17181a;color:#ddd;font:13px 'Segoe UI';padding:50px}.rounded-composer{max-width:900px;margin:300px auto 0;background:#27282a;padding:12px;border-radius:18px}.editor{height:45px}.actions{display:flex;align-items:center;gap:5px}.left{display:flex;flex:1;min-width:0}.right{display:flex;gap:5px}button{background:transparent;border:0;color:inherit;height:28px}</style></head><body>${ide?'<div class="antigravity-agent-side-panel"><div id="conversation" role="region"><div data-testid="conversation-view" data-cascade-id="11111111-1111-1111-1111-111111111111"></div>':''}<div class="rounded-composer" ${ide?'id="antigravity.agentSidePanelInputBox"':''}><div class="editor" contenteditable="true" role="combobox" aria-label="Message input"></div><div class="actions"><div class="left"><button aria-label="Add context">＋</button><button data-testid="model-selector-trigger">Gemini 3.8 Flash</button></div><div class="right"><button aria-label="Record voice memo">♩</button><button aria-label="Send message">➜</button></div></div></div>${ide?'</div></div>':''}<script>
history.replaceState({},'', '/c/11111111-1111-1111-1111-111111111111');window.testData=${JSON.stringify(fixture)};window.testPrefs={language:'zh-CN',languageGuideDismissed:true,revision:1};
window.metricsRequests=[];window.agPulseHost={getMetrics:async input=>{metricsRequests.push(input);return {connection:'live',usage:testData,preferences:testPrefs,groups:[],speed:null};},getPreferences:async()=>testPrefs,setPreferences:async x=>{if(window.failGuideSave&&x.usageGuideDismissed)throw Error('Fixture save failure');return testPrefs={...testPrefs,...x,revision:testPrefs.revision+1};}};
${ide?`window.__agPulseSurface=(${extract(surface)})();`:''}window.__agPulseI18nFactory=(${extract(sources[0])});window.__agPulseThemeFactory=(${extract(sources[1])});window.__agPulseUsageFactory=(${extract(sources[3])});(${extract(sources[2])})();
</script></body></html>`;
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html);});server.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright'),browser=await chromium.launch(process.platform==='win32'&&!process.env.CI?{channel:'msedge',headless:true}:{headless:true});
const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
const screenshot=page.screenshot.bind(page);page.screenshot=options=>screenshot({...options,path:ide?options.path.replace('fixture-','ide-fixture-'):options.path});
await mkdir(join(repo,'.data/usage'),{recursive:true});
try{
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 // Navigation can briefly leave no discoverable composer while usage is
 // closed. Its restored entry must still own a functional, localized dialog.
 await page.locator('#usage-dashboard').waitFor({state:'attached'});
 await page.evaluate(()=>document.querySelector('.rounded-composer').style.display='none');
 await page.locator('#ag-pulse-status-bar').waitFor({state:'detached'});
 await page.evaluate(()=>document.querySelector('.rounded-composer').style.display='');
 await page.locator('[data-card=cache]').waitFor({state:'visible'});
 assert.equal(await page.locator('#usage-dashboard').count(),1,'Restored composer must recreate the usage controller');
 assert.equal(await page.evaluate(()=>metricsRequests.some(input=>input.usageSync===true)),false,'Ordinary widget polling must not request historical imports');
 const usagePicker=page.locator('#usage-dashboard [data-language-picker]');
 const usageMenu=page.locator('#usage-dashboard [data-language-menu]');
 const chooseUsageLanguage=async code=>{
  await usagePicker.click();await usageMenu.locator(`[data-language="${code}"]`).click();
  await page.waitForFunction(code=>testPrefs.language===code,code);
 };
 for(const [code,label,title] of [['en','Token usage','Token usage'],['zh-TW','用量統計','用量統計'],['zh-CN','用量统计','用量统计']]){
  await page.locator('[data-card=context]').click();await page.locator('#context-card [data-language-picker]').click();
  await page.locator(`[data-language-menu]:popover-open [data-language="${code}"]`).click();
  await page.waitForFunction(code=>testPrefs.language===code,code);
  await page.waitForFunction(label=>document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-open-label').textContent===label,label);
  await page.locator('[data-card=cache]').click();await page.locator('#open-usage').click();
  await page.waitForFunction(()=>metricsRequests.some(input=>input.usageSync===true));
  assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),true);
  assert.equal(await page.locator('#title').textContent(),title);
  await page.locator('#usage-dashboard #close').click();
 }
 await page.locator('[data-card=cache]').click();await page.locator('#open-usage').click();assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),true);
 assert.equal(await page.locator('.usage-summary>div').count(),2,'Desktop and IDE share the two-column usage entry');
 assert.deepEqual(await page.locator('.usage-unit').allTextContents(),['toks','toks']);
 assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),true);assert.equal(await page.locator('#title').textContent(),'用量统计');
 assert.ok((await page.locator('#subtitle').textContent()).includes(ide?'Antigravity IDE':'Antigravity'));
 assert.equal(await page.locator('#usage-intro').isVisible(),true,'First use explains local data before acknowledgment');
 assert.ok((await page.locator('#usage-intro-history').textContent()).includes('本地历史对话'));
 const unchangedTotals=await page.locator('#totals').allTextContents();
 await usagePicker.click();
 assert.equal(await usageMenu.locator('[aria-checked=true]').getAttribute('data-language'),'zh-CN');
 await page.keyboard.press('End');
 assert.equal(await usageMenu.locator('[data-language="tr"]').evaluate(item=>item===item.getRootNode().activeElement),true);
 await page.keyboard.press('Home');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 await page.waitForFunction(()=>testPrefs.language==='zh-TW');
 assert.equal(await usagePicker.locator('[data-language-label]').textContent(),'繁體中文');
 assert.equal(await page.locator('#usage-intro-title').textContent(),'先了解您的用量統計');
 assert.equal(await page.locator('#title').textContent(),'用量統計');
 assert.equal(await page.locator('#refresh').getAttribute('aria-label'),'重新整理用量');
 assert.equal(await page.locator('#timezone').textContent(),'Asia/Shanghai · 本機統計');
 assert.equal((await page.locator('#totals').allTextContents()).join().replace(/[\p{Script=Han}\s]/gu,''),unchangedTotals.join().replace(/[\p{Script=Han}\s]/gu,''),'Locale changes never change usage totals');
 await usagePicker.click();await page.keyboard.press('Escape');
 assert.equal(await page.locator('#usage-dashboard').evaluate(e=>e.open),true,'Escape dismisses the language menu before the usage window');
 assert.equal(await usageMenu.evaluate(e=>e.matches(':popover-open')),false);
 await page.screenshot({path:join(repo,'.data/usage/fixture-zh-TW.png')});
 await chooseUsageLanguage('en');await page.waitForFunction(()=>document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('usage-intro-title').textContent==='About your token usage');
 await page.screenshot({path:join(repo,'.data/usage/fixture-intro-en.png')});
 await chooseUsageLanguage('zh-CN');await page.waitForFunction(()=>document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('usage-intro-title').textContent==='先了解你的用量统计');
 await page.screenshot({path:join(repo,'.data/usage/fixture-intro-zh.png')});
 await page.locator('#usage-dashboard #close').click();await page.locator('[data-card=cache]').click();await page.locator('#open-usage').click();assert.equal(await page.locator('#usage-intro').isVisible(),true,'Closing without acknowledgment keeps the introduction');
 await page.evaluate(()=>window.failGuideSave=true);await page.locator('#usage-intro-done').click();await page.waitForFunction(()=>document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('usage-intro-error').textContent.length>0);
 assert.equal(await page.locator('#usage-intro').isVisible(),true);assert.notEqual(await page.evaluate(()=>testPrefs.usageGuideDismissed),true);
 await page.evaluate(()=>window.failGuideSave=false);await page.locator('#usage-intro-done').click();await page.waitForFunction(()=>testPrefs.usageGuideDismissed===true);assert.equal(await page.locator('#usage-intro').isVisible(),false);
 await page.evaluate(`window.__agPulseDispose();(${extract(sources[2])})();`);await page.locator('[data-card=cache]').click();await page.locator('#open-usage').click();assert.equal(await page.locator('#usage-intro').isVisible(),false,'A fresh renderer restores onboarding completion');
 // Pointer dismissal restores the chip's focus without pinning its hover
 // card. Keyboard dismissal must still return an operable keyboard focus.
 await page.locator('#usage-dashboard #close').click();await page.mouse.move(80,80);await page.waitForTimeout(450);
 assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),true,'Pointer modal close must not reopen/pin the hover card');
 await page.locator('[data-card=cache]').hover();await page.waitForTimeout(350);assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),false);
 await page.mouse.move(80,80);await page.waitForTimeout(450);assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),true,'Hover must auto-dismiss after returning from usage');
 await page.locator('[data-card=cache]').click();await page.mouse.move(80,80);await page.waitForTimeout(450);assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),true,'Pointer-focused chip must not pin the card');
 await page.keyboard.press('Tab');await page.locator('[data-card=cache]').focus();
 assert.equal(await page.locator('[data-card=cache]').evaluate(n=>n.matches(':focus-visible')),true);
 assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),false,'Keyboard focus opens the card');
 await page.locator('#open-usage').focus();await page.keyboard.press('Enter');await page.keyboard.press('Escape');await page.waitForTimeout(450);
 assert.equal(await page.locator('[data-card=cache]').evaluate(n=>n.getRootNode().activeElement===n&&n.matches(':focus-visible')),true,'Escape restores keyboard focus');
 assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),false,'Keyboard-returned card remains operable');
 await page.locator('.editor').click();await page.waitForTimeout(450);assert.equal(await page.locator('#cache-card').evaluate(n=>n.hidden),true,'Leaving keyboard focus dismisses the card');
 await page.locator('[data-card=cache]').click();await page.locator('#open-usage').click();
 // The dashboard is account-level: underlying composer visibility or a
 // temporary missing snapshot must not close it or retain stale account data.
 await page.evaluate(()=>{document.getElementById('ag-pulse-status-bar').dataset.layout='blocked';document.querySelector('.editor').style.visibility='hidden';});await page.waitForTimeout(1200);
 assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open&&getComputedStyle(n).visibility==='visible'),true);
 await page.evaluate(()=>document.querySelector('.rounded-composer').style.display='none');await page.waitForTimeout(1200);
 assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open&&n.matches(':popover-open')&&n.getBoundingClientRect().height>100),true,'Hidden composer ancestors must not hide account usage');
 await page.evaluate(()=>document.querySelector('.rounded-composer').style.display='');
 await page.evaluate(()=>{document.querySelector('.editor').style.visibility='';document.getElementById('ag-pulse-status-bar').dataset.layout='ready';const original=agPulseHost.getMetrics;window.restoreUsageMetrics=original;agPulseHost.getMetrics=async input=>({...await original(input),usage:null});});
 await page.waitForFunction(()=>!document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('usage-waiting').hidden);
 assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),true);assert.equal(await page.locator('#overview').isVisible(),false);assert.equal(await page.locator('#totals .value').first().textContent(),'—');
 await page.evaluate(()=>{agPulseHost.getMetrics=restoreUsageMetrics;});await page.waitForFunction(()=>document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('usage-waiting').hidden);
 assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),true);
 // A replaced composer must preserve the same account usage dialog and its
 // top-layer membership; closing it must restore the strip to the new input.
 await page.evaluate(()=>{const old=document.querySelector('.rounded-composer'),replacement=old.cloneNode(true);replacement.querySelector('#ag-pulse-status-bar')?.remove();window.savedUsageDialog=document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard');old.replaceWith(replacement);});
 await page.waitForFunction(()=>savedUsageDialog.isConnected&&savedUsageDialog.matches(':popover-open'));
 assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n===savedUsageDialog&&n.open&&getComputedStyle(n).visibility==='visible'),true);
 const actionGeometry=await page.locator('#usage-dashboard .actions button').evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect(),i=b.firstElementChild.getBoundingClientRect(),chev=b.querySelector('[data-language-chevron]'),cr=chev?.getBoundingClientRect()||null,children=[...b.children].map(c=>{const bcr=c.getBoundingClientRect();return {left:bcr.left,right:bcr.right,width:bcr.width,height:bcr.height};});return {id:b.id,left:r.left,right:r.right,width:r.width,height:r.height,clientWidth:b.clientWidth,scrollWidth:b.scrollWidth,y:r.y,iconWidth:i.width,iconHeight:i.height,offsetX:(i.left+i.width/2)-(r.left+r.width/2),offsetY:(i.top+i.height/2)-(r.top+r.height/2),chevronTag:chev?.tagName?.toLowerCase()||null,chevronWidth:cr?Math.round(cr.width):0,chevronHeight:cr?Math.round(cr.height):0,chevronOffsetY:cr?(cr.top+cr.height/2)-(r.top+r.height/2):null,children};}));
 assert.equal(new Set(actionGeometry.map(b=>Math.round(b.y))).size,1);
 for(let idx=1;idx<actionGeometry.length;idx++)assert.ok(actionGeometry[idx].left>=actionGeometry[idx-1].right+6,'Header actions must not overlap: '+JSON.stringify(actionGeometry));
 for(const b of actionGeometry){
  assert.equal(Math.round(b.height),32);
  if(b.id==='locale'){
   assert.ok(b.width>32&&b.scrollWidth<=b.clientWidth+1,'Language picker must size to label without overflow: '+JSON.stringify(b));
   assert.equal(b.children.length,2);
   assert.equal(b.chevronTag,'svg');assert.equal(b.chevronWidth,12);assert.equal(b.chevronHeight,12);assert.ok(Math.abs(b.chevronOffsetY)<=1.5,'Language picker chevron must stay vertically centered: '+JSON.stringify(b));
   assert.ok(b.children[0].left>=b.left&&b.children[1].right<=b.right+0.5&&b.children[1].left>=b.children[0].right+4,'Language picker caption and chevron must stay inside button with gap: '+JSON.stringify(b));
  }else{
   assert.equal(b.width,32);assert.equal(b.iconHeight,16);assert.equal(b.offsetX,0);assert.equal(b.offsetY,0);
  }
 }
 // Manual refresh must queue behind an automatic poll, then force a fresh
 // request. An instant success must still leave a visible rotation.
 await page.evaluate(()=>{const original=agPulseHost.getMetrics;window.refreshCalls=[];window.holdAuto=true;agPulseHost.getMetrics=async input=>{refreshCalls.push({force:input.force,usageSync:input.usageSync});if(holdAuto&&!input.force){holdAuto=false;await new Promise(resolve=>window.releaseAuto=resolve);}return original(input);};});
 await page.waitForFunction(()=>typeof window.releaseAuto==='function');await page.locator('#usage-dashboard #refresh').click();
 assert.equal(await page.locator('#usage-dashboard #refresh').getAttribute('aria-busy'),'true');assert.equal(await page.evaluate(()=>refreshCalls.filter(c=>c.force).length),0);
 await page.evaluate(()=>releaseAuto());await page.waitForFunction(()=>refreshCalls.some(c=>c.force));await page.waitForFunction(()=>!document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('refresh').disabled);
 assert.equal(await page.evaluate(()=>refreshCalls.filter(c=>c.force).length),1);
 assert.equal(await page.evaluate(()=>refreshCalls.filter(c=>c.force).every(c=>c.usageSync===true)),true,'Usage refresh explicitly opts into historical import');
 assert.equal(await page.evaluate(()=>refreshCalls.filter(c=>!c.force).some(c=>c.usageSync===true)),false,'Polling an open usage window must not restart the full pass');
 await page.locator('#usage-dashboard #refresh').click();await page.waitForTimeout(100);assert.equal(await page.locator('#usage-dashboard #refresh').evaluate(n=>n.disabled&&n.querySelector('svg').getAnimations().length===1),true);
 await page.waitForFunction(()=>!document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('refresh').disabled);
 const frame=()=>page.locator('#usage-dashboard').evaluate(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});const initialFrame=await frame();
 await page.locator('#year').click();assert.equal(await page.locator('#year').getAttribute('aria-expanded'),'true');assert.equal(await page.locator('#year-menu [role=option]').count(),3);
 await page.waitForTimeout(180);await page.screenshot({path:join(repo,'.data/usage/fixture-year-dark.png')});
 await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');assert.equal(await page.locator('#year-label').textContent(),'2025年');assert.ok((await page.locator('#heat-summary').textContent()).includes('2025'));assert.equal(await page.locator('#year').getAttribute('aria-expanded'),'false');
 await page.locator('#year').focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Home');await page.keyboard.press('Enter');assert.equal(await page.locator('#year-label').textContent(),'2026年');
 await page.locator('#year').click();await page.keyboard.press('Escape');assert.equal(await page.locator('#year').getAttribute('aria-expanded'),'false');assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),true);
 await page.locator('#year').click();await page.locator('#activity-title').click();assert.equal(await page.locator('#year').getAttribute('aria-expanded'),'false');
 await page.locator('#year').click();await page.keyboard.press('Tab');assert.equal(await page.locator('#year').getAttribute('aria-expanded'),'false');assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),true);
 assert.ok(await page.locator('#heat button').count()>360);assert.equal(await page.locator('#heat button[tabindex="0"]').count(),1);
 await page.locator('#heat button[tabindex="0"]').focus();await page.keyboard.press('ArrowUp');
 await page.screenshot({path:join(repo,'.data/usage/fixture-overview.png')});
 await page.locator('[data-heat=week]').click();assert.ok((await page.locator('#heat button').count())>=52);const rows=await page.locator('#heat').evaluate(n=>new Set([...n.children].map(c=>Math.round(c.getBoundingClientRect().top))).size);assert.equal(rows,2);
 await page.locator('#details-tab').click();assert.equal(await page.locator('.bar-column').count(),31);assert.equal(await page.locator('#legend button').count(),5);
 assert.equal(await page.locator('#table-head th').count(),7);assert.ok((await page.locator('#table-body tr').first().locator('td').nth(4).textContent()).includes('66.7%'));assert.ok((await page.locator('.chart-summary').textContent()).includes('66.7%'));
 assert.deepEqual(await frame(),initialFrame,'Overview and details share a stable modal frame');
 const chartFrame=()=>page.locator('.chart').evaluate(n=>{const r=n.getBoundingClientRect();return {x:r.x,width:r.width};}),initialChart=await chartFrame();
 for(let i=0;i<5;i++)await page.locator('#previous').click();assert.equal(await page.locator('#table-body tr').count(),0);assert.deepEqual(await frame(),initialFrame,'Empty months must not shrink/recenter the window');assert.deepEqual(await chartFrame(),initialChart,'Scrollbar changes must not move the chart');
 for(let i=0;i<5;i++)await page.locator('#next').click();assert.deepEqual(await frame(),initialFrame);
 const colors=await page.locator('#legend .dot').evaluateAll(ns=>ns.map(n=>getComputedStyle(n).backgroundColor));assert.equal(new Set(colors).size,5);
 await page.locator('[data-period=week]').click();assert.equal(await page.locator('.bar-column').count(),12);
 const checkNoXOverlap=()=>page.locator('.x-label').evaluateAll(els=>{const xs=els.map(e=>({t:e.textContent,l:e.getBoundingClientRect().left,r:e.getBoundingClientRect().right}));const ov=[];for(let i=1;i<xs.length;i++)if(xs[i].l<xs[i-1].r+1)ov.push([xs[i-1].t,xs[i].t]);return ov;});
 assert.deepEqual(await checkNoXOverlap(),[],'Week x-axis labels must not overlap');
 await page.locator('[data-period=month]').click();assert.equal(await page.locator('.bar-column').count(),12);
 assert.deepEqual(await checkNoXOverlap(),[],'Month x-axis labels must not overlap');
 assert.deepEqual(await frame(),initialFrame,'Day/week/month changes must preserve the window frame');
 const multistack=page.locator('.stack').filter({has:page.locator('.bar-segment')}).last();
 const stackGeometry=await multistack.evaluate(n=>({gap:parseFloat(getComputedStyle(n).gap),height:n.getBoundingClientRect().height,segments:[...n.children].map(s=>({radius:parseFloat(getComputedStyle(s).borderTopLeftRadius),height:s.getBoundingClientRect().height}))}));
 assert.equal(stackGeometry.gap,0);assert.ok(stackGeometry.height<=227.1);assert.ok(stackGeometry.segments.every(s=>s.radius===0));
 const barProportions=await multistack.evaluate(n=>{const h=n.getBoundingClientRect().height;return {h,sum:[...n.children].reduce((s,b)=>s+parseFloat(b.style.height),0),radius:getComputedStyle(n).borderTopLeftRadius};});assert.ok(Math.abs(barProportions.h-barProportions.sum)<.2);assert.equal(barProportions.radius,'4px');
 await multistack.locator('.bar-segment').first().hover();assert.ok(await page.locator('#tip .tip-model.active').isVisible());assert.ok((await page.locator('#tip .model-share').first().textContent()).includes('%'));
 const standaloneTipClear=await multistack.evaluate(stack=>{
  const col=stack.closest('.bar-column'),tip=col.getRootNode().getElementById('tip'),cr=col.getBoundingClientRect(),tr=tip.getBoundingClientRect();
  return {noOverlap:tr.right<=cr.left+1||tr.left>=cr.right-1||tr.bottom<=cr.top+1||tr.top>=cr.bottom-1,cr:{l:cr.left,r:cr.right,t:cr.top,b:cr.bottom},tr:{l:tr.left,r:tr.right,t:tr.top,b:tr.bottom}};
 });
 assert.equal(standaloneTipClear.noOverlap,true,'Standalone tooltip must not cover the hovered bar: '+JSON.stringify(standaloneTipClear));
 await page.locator('#legend button').first().click();assert.equal(await page.locator('#legend button').first().getAttribute('aria-pressed'),'false');assert.equal(await page.locator('#table-body tr').count(),4);
 await page.screenshot({path:join(repo,'.data/usage/fixture-details.png')});
 await page.locator('#legend button').first().click();await page.mouse.move(80,80);await page.waitForTimeout(180);await page.screenshot({path:join(repo,'.data/usage/fixture-details-all-models.png')});
 await page.locator('[data-period=day]').click();await page.screenshot({path:join(repo,'.data/usage/fixture-details-day.png')});
 const stable=await page.evaluate(async()=>{const v=document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot;const bar=v.querySelector('.bar-column');testData.updatedAt=new Date().toISOString();await new Promise(r=>setTimeout(r,3500));return bar===v.querySelector('.bar-column');});assert.equal(stable,true,'Identical poll must preserve chart/focus DOM');
 await chooseUsageLanguage('en');await page.waitForFunction(()=>document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('usage-dashboard').firstElementChild.shadowRoot.getElementById('title').textContent==='Token usage');
 await page.evaluate(()=>{document.body.style.background='#f5f5f5';document.body.style.color='#222';document.documentElement.dataset.theme='light';});await page.waitForTimeout(700);
 const lightColors=await page.locator('#legend .dot').evaluateAll(ns=>ns.map(n=>getComputedStyle(n).backgroundColor));assert.notDeepEqual(lightColors,colors,'Theme changes regenerate model colors');assert.equal(new Set(lightColors).size,5);
 await page.screenshot({path:join(repo,'.data/usage/fixture-light.png')});
 await page.evaluate(()=>document.documentElement.style.setProperty('--primary','#b85c36'));await page.waitForTimeout(300);
 const warmColors=await page.locator('#legend .dot').evaluateAll(ns=>ns.map(n=>getComputedStyle(n).backgroundColor));assert.notDeepEqual(warmColors,lightColors,'Changing a custom accent regenerates the palette');assert.equal(new Set(warmColors).size,5);
 await page.screenshot({path:join(repo,'.data/usage/fixture-warm-light.png')});
 await page.evaluate(()=>document.documentElement.style.setProperty('--background','#30231b'));await page.waitForTimeout(300);
 const customColors=await page.locator('#legend .dot').evaluateAll(ns=>ns.map(n=>getComputedStyle(n).backgroundColor));assert.notDeepEqual(customColors,warmColors,'Actual background controls chart contrast even with a light theme label');
 const minContrast=await page.locator('#legend .dot').evaluateAll(ns=>{const lum=a=>a.reduce((s,v,i)=>{v/=255;return s+(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)*[.2126,.7152,.0722][i];},0),bg=lum([48,35,27]);return Math.min(...ns.map(n=>{const fg=lum(getComputedStyle(n).backgroundColor.match(/[\d.]+/g).map(Number));return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);}));});assert.ok(minContrast>=3);
 await page.screenshot({path:join(repo,'.data/usage/fixture-warm-dark.png')});
 await page.evaluate(()=>{document.documentElement.style.removeProperty('--primary');document.documentElement.style.removeProperty('--background');});await page.waitForTimeout(300);
 await page.locator('#overview-tab').click();await page.locator('#year').click();assert.ok(await page.locator('#year-menu').evaluate(n=>n.getBoundingClientRect().right<=innerWidth));await page.waitForTimeout(180);await page.screenshot({path:join(repo,'.data/usage/fixture-year-light.png')});await page.keyboard.press('Escape');
 await page.setViewportSize({width:430,height:800});await page.waitForTimeout(500);
 const narrowHeader=await page.locator('#usage-dashboard').evaluate(n=>{
  const dr=n.getBoundingClientRect(),bs=[...n.firstElementChild.shadowRoot.querySelectorAll('.actions button')].map(b=>{const r=b.getBoundingClientRect();return {id:b.id,left:r.left,right:r.right,top:r.top,width:r.width,height:r.height};});
  return {dialogRight:dr.right,viewportRight:innerWidth,bs};
 });
 assert.ok(narrowHeader.dialogRight<=narrowHeader.viewportRight);
 for(let idx=1;idx<narrowHeader.bs.length;idx++)assert.ok(narrowHeader.bs[idx].left>=narrowHeader.bs[idx-1].right+6,'Narrow header actions must not overlap: '+JSON.stringify(narrowHeader));
 assert.ok(narrowHeader.bs.at(-1).right<=narrowHeader.dialogRight,'Narrow header actions must stay inside dialog: '+JSON.stringify(narrowHeader));
 await page.screenshot({path:join(repo,'.data/usage/fixture-narrow.png')});
 assert.equal(await page.locator('#usage-intro').isVisible(),false,'Normal language/theme changes do not reset acknowledgment');
 await page.keyboard.press('Escape');assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),false);
 await page.waitForFunction(()=>document.getElementById('ag-pulse-status-bar')?.parentElement===document.querySelector('.rounded-composer .actions'));
 await page.setViewportSize({width:1280,height:900});await page.locator('[data-card=cache]').click();await page.locator('#open-usage').click();
 await page.evaluate(()=>{testData={...testData,accountKey:'new-account',days:[],models:[],requests:0,totalTokens:0,todayTokens:0,weekTokens:0,monthTokens:0};});await page.waitForTimeout(3500);assert.equal(await page.locator('#usage-dashboard').evaluate(n=>n.open),true,'Account changes retain the frame with fresh, isolated data');assert.equal(await page.locator('#totals .value').first().textContent(),'0Token');
 await page.evaluate(`window.__agPulseDispose();window.__agPulseUsageGuidePreview=true;(${extract(sources[2])})();`);await page.locator('[data-card=cache]').click();await page.locator('#open-usage').click();assert.equal(await page.locator('#usage-intro').isVisible(),true,'Local acceptance mode replays the introduction without clearing user data');
 await page.locator('#usage-intro-done').click();await page.waitForTimeout(100);assert.equal(await page.locator('#usage-intro').isVisible(),false);
 await chooseUsageLanguage('zh-CN');await page.waitForTimeout(150);assert.equal(await page.locator('#usage-intro').isVisible(),true,'Local replay: changing language resets the introduction');
 await page.locator('#usage-intro-done').click();await page.evaluate(()=>document.documentElement.style.setProperty('--primary','#46895e'));await page.waitForTimeout(400);assert.equal(await page.locator('#usage-intro').isVisible(),true,'Local replay: changing theme resets the introduction');
 await page.waitForTimeout(3500);assert.equal(await page.locator('#usage-intro').isVisible(),true,'Polling must not dismiss a replayed introduction');
  const embedPage=await browser.newPage({viewport:{width:660,height:280}});embedPage.on('pageerror',e=>errors.push(e.message));
 await embedPage.goto(`http://127.0.0.1:${server.address().port}`);
 await embedPage.evaluate(()=>{
   const host=document.createElement('div');host.id='embed-period-check';host.style.cssText='width:460px;background:#fff;';
   const stickyHead=document.createElement('header');stickyHead.id='embed-sticky-head';stickyHead.textContent='Usage';stickyHead.style.cssText='position:sticky;top:0;height:40px;z-index:20;background:#fff;color:#17181a;';
   document.body.style.padding='0';document.body.replaceChildren(stickyHead,host);
   document.documentElement.style.setProperty('--panel-sticky-height','40px');document.documentElement.style.scrollPaddingTop='var(--panel-sticky-height)';
  const lang=window.__agPulseI18nFactory('zh-CN'),theme=window.__agPulseThemeFactory();
  const s=document.createElement('style');s.textContent=theme.css('#embed-period-check');document.head.append(s);host.dataset.pulseTheme='light';
  const ud=window.__agPulseUsageFactory({root:host,language:lang,embedded:true,showHeaderTabs:false,themeHost:host,...(window.__agPulseSurface?{setMarkup:window.__agPulseSurface.setMarkup}:{})});
  ud.setTab('details');ud.open(testData);window.__embedUd=ud;window.__embedHost=host;
 });
 for(const w of [460,280]){
  await embedPage.evaluate(width=>{window.__embedHost.style.width=width+'px';window.__embedUd.renderIfVisible();},w);
  for(const [per,expectedCols] of [['week',8],['month',6],['day',31]]){
   const immediateBg=await embedPage.evaluate(p=>{
    const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
    sr.querySelector(`[data-period="${p}"]`).click();
    return getComputedStyle(sr.querySelector('#period-controls button[aria-pressed="true"]')).backgroundColor;
   },per);
   assert.notEqual(immediateBg,'rgba(0, 0, 0, 0)',`embed ${w}px ${per} immediate active pill`);
   await embedPage.waitForTimeout(200);
   const r=await embedPage.evaluate(()=>{
    const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
    const wrap=sr.querySelector('.chart-wrap'),xs=[...sr.querySelectorAll('.x-label')].map(e=>({t:e.textContent,l:e.getBoundingClientRect().left,r:e.getBoundingClientRect().right}));
    const overlaps=[];for(let i=1;i<xs.length;i++)if(xs[i].l<xs[i-1].r+1)overlaps.push([xs[i-1].t,xs[i].t]);
    const controls=sr.getElementById('period-controls'),activeBtn=controls.querySelector('button[aria-pressed="true"]');
    return {cols:sr.querySelectorAll('#plot .bar-column').length,wrapOverflow:wrap.scrollWidth>wrap.clientWidth+1,overlaps,segBg:getComputedStyle(controls).backgroundColor,activeBg:getComputedStyle(activeBtn).backgroundColor,firstLegend:sr.querySelector('#legend button')?.textContent||'',firstRow:sr.querySelector('#table-body tr td')?.textContent||''};
   });
   assert.equal(r.cols,expectedCols,`embed ${w}px ${per} cols`);
   assert.equal(r.wrapOverflow,false,`embed ${w}px ${per} wrapOverflow`);
   assert.deepEqual(r.overlaps,[],`embed ${w}px ${per} overlaps`);
   assert.notEqual(r.activeBg,r.segBg,`embed ${w}px ${per} contrast`);
   assert.notEqual(r.activeBg,'rgba(0, 0, 0, 0)',`embed ${w}px ${per} opaque active pill`);
   assert.equal(r.firstLegend,r.firstRow,`embed ${w}px ${per} legend order`);
  }
 }
  const embed=embedPage.locator('#usage-embed');
  const assertMenuVisible=async menu=>{
   await menu.waitFor();
   const bounds=await menu.evaluate(e=>{
    const box=e.getBoundingClientRect();
    return {top:box.top,bottom:box.bottom,stickyBottom:document.getElementById('embed-sticky-head').getBoundingClientRect().bottom,viewportBottom:document.documentElement.clientHeight};
   });
   assert.ok(bounds.top>=bounds.stickyBottom&&bounds.bottom<=bounds.viewportBottom,JSON.stringify(bounds));
  };
  const docScroll=()=>embedPage.evaluate(()=>{
   const doc=document.scrollingElement,before=doc.scrollTop,max=doc.scrollHeight-doc.clientHeight;
   doc.scrollTop=before+24<=max?before+24:before-24;
   return {before,after:doc.scrollTop};
  });
  await embedPage.evaluate(()=>window.__embedHost.style.width='100%');
  await embedPage.setViewportSize({width:660,height:180});
  const table=embed.locator('.table-wrap');
  await embed.locator('#table-head th').first().waitFor();
  await embed.locator('.table-wrap.has-x-overflow').waitFor({state:'detached'});
  const wideTable=await table.evaluate(wrap=>{
   const doc=document.scrollingElement,head=document.querySelector('#embed-sticky-head'),th=wrap.querySelector('th');
   const body=wrap.getRootNode().querySelector('.page-body'),tableTop=wrap.getBoundingClientRect().top+doc.scrollTop;
   doc.scrollTop=tableTop-head.offsetHeight+12;
   return {flow:getComputedStyle(body).overflowY,bodyExcess:body.scrollHeight-body.clientHeight,documentTop:doc.scrollTop,documentWidth:doc.scrollWidth-doc.clientWidth,tableOverflow:getComputedStyle(wrap).overflowX,tableTop:wrap.getBoundingClientRect().top,headerTop:th.getBoundingClientRect().top,stickyBottom:head.getBoundingClientRect().bottom};
  });
  assert.equal(wideTable.flow,'visible');
  assert.equal(wideTable.tableOverflow,'visible');
  assert.ok(wideTable.bodyExcess<=1&&wideTable.documentWidth<=1&&wideTable.documentTop>0,JSON.stringify(wideTable));
  assert.ok(wideTable.tableTop<wideTable.stickyBottom&&Math.abs(wideTable.headerTop-wideTable.stickyBottom)<=1,JSON.stringify(wideTable));
  await embedPage.screenshot({path:join(repo,`.data/usage/${ide?'ide-':''}fixture-embedded-sticky-table.png`)});
  await embedPage.setViewportSize({width:280,height:280});
  await embed.locator('.table-wrap.has-x-overflow').waitFor();
  const narrowTable=await table.evaluate(wrap=>{
   wrap.scrollLeft=40;
   const doc=document.scrollingElement;
   return {left:wrap.scrollLeft,overflowX:getComputedStyle(wrap).overflowX,verticalExcess:wrap.scrollHeight-wrap.clientHeight,documentExcess:doc.scrollWidth-doc.clientWidth,headerPosition:getComputedStyle(wrap.querySelector('th')).position};
  });
  assert.equal(narrowTable.overflowX,'auto');
  assert.equal(narrowTable.headerPosition,'static');
  assert.ok(narrowTable.left>0&&narrowTable.verticalExcess<=1&&narrowTable.documentExcess<=1,JSON.stringify(narrowTable));
  await embedPage.setViewportSize({width:660,height:280});
  await embed.locator('.table-wrap.has-x-overflow').waitFor({state:'detached'});
  const rangeTrigger=embed.locator('#range-preset');
  await rangeTrigger.evaluate(e=>e.scrollIntoView({block:'center'}));
  await rangeTrigger.click();
  await assertMenuVisible(embed.locator('#range-menu:popover-open'));
  let offset=await docScroll();assert.notEqual(offset.after,offset.before);
  await embed.locator('#range-menu:popover-open').waitFor({state:'detached'});
  assert.equal(await rangeTrigger.getAttribute('aria-expanded'),'false');
  const bar=embed.locator('#plot .bar-column:has(.bar-segment)').last();
  await bar.evaluate(e=>e.scrollIntoView({block:'center'}));
  await embedPage.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const tipBeforeScroll=await bar.evaluate(e=>{
   e.focus({preventScroll:true});
   const tip=e.getRootNode().getElementById('tip'),box=tip.getBoundingClientRect();
   return {visible:!tip.hidden,top:box.top,bottom:box.bottom,stickyBottom:document.getElementById('embed-sticky-head').getBoundingClientRect().bottom,viewportBottom:document.documentElement.clientHeight,barTop:e.getBoundingClientRect().top,barBottom:e.getBoundingClientRect().bottom,tipText:tip.textContent};
  });
  assert.ok(tipBeforeScroll.visible&&tipBeforeScroll.top>=tipBeforeScroll.stickyBottom&&tipBeforeScroll.bottom<=tipBeforeScroll.viewportBottom,JSON.stringify(tipBeforeScroll));
  await embed.locator('#tip').waitFor({state:'visible'});
  offset=await docScroll();assert.notEqual(offset.after,offset.before);
  await embed.locator('#tip').waitFor({state:'hidden'});
  // Short viewport + multi-model tooltip must stay bounded and visible rather than disappearing
  await embedPage.setViewportSize({width:660,height:240});
  await bar.evaluate(e=>{e.blur();e.scrollIntoView({block:'end'});});
  await embedPage.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const shortTip=await bar.evaluate(e=>{
   e.focus({preventScroll:true});
   const tip=e.getRootNode().getElementById('tip'),box=tip.getBoundingClientRect(),stickyBottom=document.getElementById('embed-sticky-head').getBoundingClientRect().bottom;
   return {visible:!tip.hidden,top:box.top,bottom:box.bottom,stickyBottom,viewportBottom:document.documentElement.clientHeight,overflowY:getComputedStyle(tip).overflowY};
  });
  assert.ok(shortTip.visible&&shortTip.top>=shortTip.stickyBottom&&shortTip.bottom<=shortTip.viewportBottom&&shortTip.overflowY==='auto',JSON.stringify(shortTip));
  await embedPage.setViewportSize({width:660,height:280});
 await embedPage.evaluate(()=>{window.__embedUd.setTab('overview');});
  const yearTrigger=embed.locator('#year');
  await yearTrigger.evaluate(e=>e.scrollIntoView({block:'center'}));
  await yearTrigger.click();
  await assertMenuVisible(embed.locator('#year-menu:popover-open'));
  offset=await docScroll();assert.notEqual(offset.after,offset.before);
  await embed.locator('#year-menu:popover-open').waitFor({state:'detached'});
  assert.equal(await yearTrigger.getAttribute('aria-expanded'),'false');
  await embedPage.evaluate(()=>{window.__embedHost.style.width='280px';window.__embedUd.renderIfVisible();});
  await embedPage.setViewportSize({width:660,height:760});
 const embedHeatCols=[];
 for(const w of [420,280]){
  const prevCols=await embedPage.evaluate(()=>window.__embedHost.querySelector('#usage-embed > div').shadowRoot.querySelectorAll('#heat button').length/7);
  await embedPage.evaluate(px=>{window.__embedHost.style.width=px+'px';},w);
  await embedPage.waitForFunction(([px,prev])=>{
   const sr=window.__embedHost.querySelector('#usage-embed > div')?.shadowRoot;
   const wrap=sr?.querySelector('.heat-wrap');
   const cols=(sr?.querySelectorAll('#heat button').length||0)/7;
   return !!wrap&&wrap.clientWidth>0&&wrap.clientWidth<=px&&cols>0&&cols!==prev;
  },[w,prevCols],{timeout:3000});
  await embedPage.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const hCheck=await embedPage.evaluate(()=>{
   const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot,wrap=sr.querySelector('.heat-wrap'),btns=[...sr.querySelectorAll('#heat button')],empty=btns.find(b=>b.dataset.level==='0'),sw=sr.querySelector('.swatch:not([data-level])'),r=btns[0]?.getBoundingClientRect();
   return {count:btns.length,cols:btns.length/7,overflow:wrap?wrap.scrollWidth>wrap.clientWidth:true,swatchBorder:sw?getComputedStyle(sw).borderTopColor:'rgba(0, 0, 0, 0)',emptyBorder:empty?getComputedStyle(empty).borderTopColor:null,cellW:r?.width||0,diff:r?Math.abs(r.width-r.height):99};
  });
  assert.ok(hCheck.count>=84&&hCheck.count<=140&&hCheck.count%7===0,`embed ${w}px heat count=${hCheck.count}`);
  assert.equal(hCheck.overflow,false,`embed ${w}px heatmap must not overflow horizontally`);
  assert.notEqual(hCheck.swatchBorder,'rgba(0, 0, 0, 0)',`embed ${w}px empty scale swatch should show hairline border`);
  if(hCheck.emptyBorder!==null)assert.notEqual(hCheck.emptyBorder,'rgba(0, 0, 0, 0)',`embed ${w}px empty heat cell should show hairline border`);
  assert.ok(hCheck.cellW>=12&&hCheck.diff<=1.5,`embed ${w}px heat cells must stay crisp squares: ${JSON.stringify(hCheck)}`);
  embedHeatCols.push(hCheck.cols);
 }
 assert.ok(embedHeatCols[0]>embedHeatCols[1],`embed 420px (${embedHeatCols[0]}w) should render more columns than 280px (${embedHeatCols[1]}w)`);
 // Issue #67: embedded dense daily stacked bars, pill legend without internal scrollbar, and 7+ model foldable toggle
 await embedPage.evaluate(()=>{
  window.__embedHost.style.width='420px';
  window.__embedUd.setTab('details');
  const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
  sr.querySelector('[data-period="day"]').click();
 });
 await embedPage.waitForTimeout(80);
 const chart67=await embedPage.evaluate(()=>{
  const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
  const plot=sr.getElementById('plot'),legend=sr.getElementById('legend'),stack=sr.querySelector('.plot .stack'),btn=sr.querySelector('#legend button');
  return {
   dense:plot.classList.contains('is-dense'),
   stackPct:stack?Math.round((stack.getBoundingClientRect().width/stack.parentElement.getBoundingClientRect().width)*100):0,
   stackRadius:stack?getComputedStyle(stack).borderTopLeftRadius:'',
   legendOverflowY:getComputedStyle(legend).overflowY,
   pillRadius:btn?getComputedStyle(btn).borderTopLeftRadius:'',
   toggleHidden:sr.getElementById('legend-toggle').hidden,
  };
 });
 assert.equal(chart67.dense,true);
 assert.ok(chart67.stackPct>=80,`Dense day bar width should fill ~84%, got ${chart67.stackPct}%`);
 assert.equal(chart67.stackRadius,'2px');
 assert.notEqual(chart67.legendOverflowY,'auto','Legend should use flow pills/toggle rather than an inner scrollbar');
 assert.equal(chart67.pillRadius,'999px');
 assert.equal(chart67.toggleHidden,true,'5 models fit cleanly without needing fold toggle');
 // Feed 8 models into embedded view and test #legend-toggle fold/expand while keeping all 8 buttons in #legend
 await embedPage.evaluate(()=>{
  const extraModels=['Gemini 4 Neon','Gemini 4 Flash','Claude Sonnet 4.6','Claude Opus 4.6','GPT-5.4','o4-mini','DeepSeek R1','Qwen Max'];
  const dayModels=Object.fromEntries(extraModels.map((m,i)=>[m,{input:40000-i*3000,output:8000,total:48000-i*3000,requests:4,cached:20000}]));
  const clone={...testData,accountKey:'acct-8-models',models:extraModels,days:testData.days.map(d=>({...d,models:dayModels}))};
  window.__embedUd.open(clone);
 });
 await embedPage.waitForTimeout(80);
 const foldBefore=await embedPage.evaluate(()=>{
  const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
  return {buttons:sr.querySelectorAll('#legend button').length,folded:sr.getElementById('legend').classList.contains('is-folded'),toggleHidden:sr.getElementById('legend-toggle').hidden,expanded:sr.getElementById('legend-toggle').getAttribute('aria-expanded')};
 });
 assert.equal(foldBefore.buttons,8);
 assert.equal(foldBefore.folded,true);
 assert.equal(foldBefore.toggleHidden,false);
 assert.equal(foldBefore.expanded,'false');
 await embedPage.evaluate(()=>{window.__embedHost.querySelector('#usage-embed > div').shadowRoot.getElementById('legend-toggle').click();});
 const foldAfter=await embedPage.evaluate(()=>{
  const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
  return {folded:sr.getElementById('legend').classList.contains('is-folded'),expanded:sr.getElementById('legend-toggle').getAttribute('aria-expanded')};
 });
 assert.equal(foldAfter.folded,false);
 assert.equal(foldAfter.expanded,'true');
 // 8-model tooltip in a short viewport must become pointer-scrollable and survive moving pointer into #tip
 await embedPage.setViewportSize({width:660,height:240});
 const bar8=embed.locator('#plot .bar-column:has(.bar-segment)').last();
 await bar8.evaluate(e=>e.scrollIntoView({block:'end'}));
 await embedPage.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const barBox=await bar8.boundingBox();
 await embedPage.mouse.move(barBox.x+barBox.width/2,barBox.y+barBox.height/2);
 await embed.locator('#tip').waitFor({state:'visible'});
 const tipBox=await embed.locator('#tip').evaluate(tip=>{const r=tip.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height,scrollH:tip.scrollHeight,clientH:tip.clientHeight,pointerEvents:getComputedStyle(tip).pointerEvents};});
 assert.ok(tipBox.scrollH>tipBox.clientH+1&&tipBox.pointerEvents==='auto',JSON.stringify(tipBox));
 await embedPage.mouse.move(tipBox.left+tipBox.width/2,tipBox.top+tipBox.height/2);
 await embedPage.mouse.wheel(0,120);
 await embedPage.waitForFunction(()=>{const tip=document.querySelector('#usage-embed > div')?.shadowRoot?.getElementById('tip');return Boolean(tip&&!tip.hidden&&tip.scrollTop>0);},{timeout:3000});
 const tipScroll=await embed.locator('#tip').evaluate(tip=>({visible:!tip.hidden,scrollTop:tip.scrollTop}));
 assert.ok(tipScroll.visible&&tipScroll.scrollTop>0,JSON.stringify(tipScroll));
 await embedPage.mouse.move(4,4);
 await embed.locator('#tip').waitFor({state:'hidden'});
 // Issue #180: 17-model monthly bucket must cap rows (Top 6 + Other 11), pin hovered tail model, and never cover hovered bar across wide & narrow embedded widths.
 await embedPage.evaluate(()=>{
  const models17=Array.from({length:17},(_,i)=>`Model ${String(i+1).padStart(2,'0')}`);
  const dayModels=Object.fromEntries(models17.map((m,i)=>[m,{uncached:(17-i)*10000,cacheRead:(17-i)*20000,cacheWrite:0,output:(17-i)*5000,total:(17-i)*35000,requests:17-i}]));
  const clone={...testData,accountKey:'acct-17-models',models:models17,days:testData.days.map(d=>({...d,models:dayModels}))};
  window.__embedUd.open(clone);
  const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
  sr.querySelector('[data-period="month"]').click();
 });
 for(const [w,h,colIndex] of [[820,700,4],[400,700,2]]){
  await embedPage.setViewportSize({width:Math.max(w,840),height:h});
  await embedPage.evaluate(width=>{window.__embedHost.style.width=width+'px';window.__embedUd.renderIfVisible();},w);
  const col=embed.locator('#plot .bar-column:has(.bar-segment)').nth(colIndex);
  await col.evaluate(e=>e.scrollIntoView({block:'center'}));
  await embedPage.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const geom=await col.evaluate(e=>{
   e.focus({preventScroll:true});
   const sr=e.getRootNode(),tip=sr.getElementById('tip'),cr=e.getBoundingClientRect(),tr=tip.getBoundingClientRect(),stickyBottom=document.getElementById('embed-sticky-head').getBoundingClientRect().bottom;
   const noOverlap=tr.right<=cr.left+1||tr.left>=cr.right-1||tr.bottom<=cr.top+1||tr.top>=cr.bottom-1;
   return {visible:!tip.hidden,rows:tip.querySelectorAll('.tip-model').length,otherText:tip.querySelector('.tip-other')?.textContent||'',noOverlap,inBounds:tr.top>=stickyBottom&&tr.bottom<=document.documentElement.clientHeight&&tr.left>=0&&tr.right<=window.__embedHost.getBoundingClientRect().right+1,cr:{l:cr.left,r:cr.right,t:cr.top,b:cr.bottom},tr:{l:tr.left,r:tr.right,t:tr.top,b:tr.bottom}};
  });
  assert.equal(geom.visible,true,`17-model ${w}px tooltip visible`);
  assert.equal(geom.rows,6,`17-model ${w}px tooltip should cap at 6 models: ${JSON.stringify(geom)}`);
  assert.match(geom.otherText,/11/,`17-model ${w}px tooltip should summarize remaining 11 models: ${JSON.stringify(geom)}`);
  assert.equal(geom.noOverlap,true,`17-model ${w}px tooltip must not overlap hovered bar: ${JSON.stringify(geom)}`);
  assert.equal(geom.inBounds,true,`17-model ${w}px tooltip must stay inside host bounds: ${JSON.stringify(geom)}`);
  // Hovering a tail model (Model 14) outside Top 6 must still surface it as active without expanding past 6 + Other.
  const tailSeg=col.locator('.bar-segment[data-model="Model 14"]');
  const tailCheck=await tailSeg.evaluate(seg=>{
   const colEl=seg.closest('.bar-column');
   seg.dispatchEvent(new PointerEvent('pointermove',{bubbles:true}));
   const tip=colEl.getRootNode().getElementById('tip');
   return {rows:tip.querySelectorAll('.tip-model').length,activeText:tip.querySelector('.tip-model.active')?.textContent||'',otherText:tip.querySelector('.tip-other')?.textContent||''};
  });
  assert.equal(tailCheck.rows,6,`tail hover ${w}px keeps 6 model rows`);
  assert.match(tailCheck.activeText,/Model 14/,`tail hover ${w}px pins Model 14 as active`);
  assert.match(tailCheck.otherText,/11/,`tail hover ${w}px keeps remaining count at 11`);
  await col.evaluate(e=>e.blur());
 }
 // Issue #207: keyed DOM patching preserves nodes across sort/refresh, smooth Bezier curve mode renders SVG area & peak badge, and 3-color ratio bar updates.
 const smoothCheck=await embedPage.evaluate(()=>{
  const sr=window.__embedHost.querySelector('#usage-embed > div').shadowRoot;
  const firstMetric=sr.querySelector('#totals .metric');
  const firstRow=sr.querySelector('#table-body tr');
  const firstLegend=sr.querySelector('#legend button');
  sr.querySelector('[data-table-sort="output"]').click();
  const sameMetric=sr.querySelector('#totals .metric')===firstMetric;
  const sameLegend=sr.querySelector('#legend button')===firstLegend;
  const preservedRow=[...sr.querySelectorAll('#table-body tr')].includes(firstRow);
  const ratioVisible=!sr.getElementById('ratio-strip').hidden&&sr.querySelectorAll('#ratio-meta .ratio-item').length===3;
  sr.querySelector('[data-chart-mode="curve"]').click();
  const curveLine=sr.querySelector('.curve-line')?.getAttribute('d')||'';
  const curveArea=sr.querySelector('.curve-area')?.getAttribute('d')||'';
  const peakText=sr.querySelector('.curve-peak-badge')?.textContent||'';
  const hitCount=sr.querySelectorAll('.curve-hit').length;
  sr.querySelector('[data-chart-mode="bars"]').click();
  return {sameMetric,sameLegend,preservedRow,ratioVisible,curveLine,curveArea,peakText,hitCount};
 });
 assert.equal(smoothCheck.sameMetric,true,'#totals metric DOM nodes must be reused in place');
 assert.equal(smoothCheck.sameLegend,true,'#legend button DOM nodes must be reused in place');
 assert.equal(smoothCheck.preservedRow,true,'#table-body tr DOM nodes must be reused in place across sort');
 assert.equal(smoothCheck.ratioVisible,true,'3-color token ratio bar must render 3 breakdown items');
 assert.match(smoothCheck.curveLine,/C /,'Curve mode must render cubic Bezier path');
 assert.match(smoothCheck.curveArea,/Z$/,'Curve mode must render closed area path');
 assert.ok(smoothCheck.peakText.length>0&&smoothCheck.hitCount>0,JSON.stringify(smoothCheck));
 await embedPage.close();
 assert.deepEqual(errors,[]);console.log(JSON.stringify({host:ide?'ide':'desktop',trustedTypes:ide,checks:'Usage entry and onboarding persistence/retry/local replay; hover dismissal and keyboard return; themed year menu; stable frame; heatmap and model chart/filter; polling; language/theme; narrow layout; account isolation; missing snapshots and composer replacement',passed:true}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
