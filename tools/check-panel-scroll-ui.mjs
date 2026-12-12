// Scroll layout mode: accordion sections in one continuous flow, with the
// classic tab bar hidden. Covers defaults, toggling, multi-open, persistence
// across reloads, and the round trip back to tabs mode.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {panelAppSource,panelPageSource} from '../sidecars/panel/panel-source.mjs';
import {trajectoryMetrics} from '../sidecars/panel/metrics.mjs';
const createTheme=createRequire(import.meta.url)('../compat/theme.cjs');
const repo=join(dirname(fileURLToPath(import.meta.url)),'..');
const html=panelPageSource();
const code=panelAppSource(),errors=[];
const id='11111111-1111-1111-1111-111111111111';
const prefs={language:'en',revision:1};
const transcriptSample={version:1,status:'ready',complete:true,userTokens:100,assistantTokens:200,toolTokens:50,systemTokens:10,totalTokens:360,matchedSteps:4,compactionMarkers:1,imageSteps:0};
const sample=()=>({connection:'live',serverTime:new Date().toISOString(),quotaUpdatedAt:new Date().toISOString(),preferences:prefs,groups:[{id:'gemini',name:'Gemini',windows:{'5h':{available:true,remaining:.8,resetAt:new Date(Date.now()+3600000).toISOString()},weekly:{available:true,remaining:.75,resetAt:new Date(Date.now()+86400000).toISOString()}}}],speed:{transcriptStats:transcriptSample,...trajectoryMetrics({trajectory:{cascadeId:id,steps:[{type:'USER_INPUT'}],generatorMetadata:Array.from({length:3},(_,i)=>({chatModel:{modelDisplayName:'Gemini 3.8 Flash',streamingDuration:'2.5s',timeToFirstToken:'1.2s',usage:{messageId:'fixture-'+i,inputTokens:4975,cacheReadTokens:14925,outputTokens:100,responseOutputTokens:100,cacheWriteTokens:0,apiProvider:'API_PROVIDER_GOOGLE_GEMINI'},chatStartMetadata:{contextWindowMetadata:{estimatedTokensUsed:20000,maxContextTokens:100000}}}}))}})}});
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'),path=url.pathname;
 if(path==='/api/metrics'||path==='/api/preferences'){
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
  if(req.method==='OPTIONS'){res.end();return;}
  res.setHeader('Content-Type','application/json');
  if(path==='/api/metrics'){res.end(JSON.stringify(sample()));return;}
  if(req.method==='POST'){let text='';for await(const chunk of req)text+=chunk;Object.assign(prefs,JSON.parse(text));prefs.revision+=1;}
  res.end(JSON.stringify(prefs));return;
 }
 if(path==='/api/usage'||path.startsWith('/api/usage-')||path==='/api/insights'||path==='/api/requests'||path==='/api/sessions'){
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({}));return;
 }
 if(path==='/app.js'){res.setHeader('Content-Type','application/javascript');res.end(url.searchParams.has('v')?code:'throw new Error("stale");');return;}
 if(path==='/styles.css'){res.setHeader('Content-Type','text/css');res.end(url.searchParams.has('v')?await readFile(join(repo,'sidecars/panel/styles.css')):'');return;}
 if(path==='/theme.css'){res.setHeader('Content-Type','text/css');res.end(createTheme().css(':root'));return;}
 if(path==='/preload.js'){res.setHeader('Content-Type','application/javascript');res.end(`window.sidecar={conversationId:${JSON.stringify(id)},fetch:(p,init)=>fetch(p,init)};`);return;}
 if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html.replace('<script defer src=','<script src='));return;}
 res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true});
const results=[];
try{
 const context=await browser.newContext({viewport:{width:400,height:640}});
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));

 // 1. 默认 tabs 模式：页签可见，手风琴头不渲染
 await page.goto(base+'/?sync');
 await page.locator('#strip-tps').waitFor();
 assert.equal(await page.locator('.panel-view-switch').isVisible(),true,'tabs mode shows the tab bar');
 assert.equal(await page.locator('.scroll-sec-head').first().isVisible(),false,'tabs mode hides accordion headers');
 assert.equal(await page.locator('.scroll-sec-head').count(),5,'five accordion headers exist in DOM');
 assert.equal(await page.locator('.widget').getAttribute('data-layout'),'tabs');
 assert.equal(await page.locator('#panel-layout-toggle').isVisible(),true,'header layout toggle visible in tabs mode');
 assert.equal((await page.locator('#panel-layout-toggle').textContent()).trim(),'Layout: Tabs','toggle label shows current mode');
 assert.equal(await page.locator('#panel-layout-toggle').getAttribute('aria-label'),'Layout: Tabs');

 // 2. 外观弹层切到 scroll
 await page.locator('#panel-appearance-toggle').click();
 await page.locator('[data-panel-layout-choice="scroll"]').waitFor();
 assert.equal(await page.locator('[data-panel-layout-choice="tabs"]').getAttribute('aria-pressed'),'true');
 await page.locator('[data-panel-layout-choice="scroll"]').click();
 await page.waitForFunction(()=>document.querySelector('.widget')?.dataset.layout==='scroll');
 assert.equal(await page.evaluate(()=>localStorage.getItem('ag-pulse-panel-layout')),'scroll','layout choice persists');
 assert.equal((await page.locator('#panel-layout-toggle').textContent()).trim(),'Layout: Scroll','toggle label follows the mode');
 assert.equal(await page.locator('#panel-layout-toggle').getAttribute('aria-label'),'Layout: Scroll');

 // 3. scroll 模式结构：页签隐藏，五区头可见，默认开合正确
 assert.equal(await page.locator('.panel-view-switch').isVisible(),false,'scroll mode hides the tab bar');
 for(const view of ['session','sessions','requests','insights','models'])
  assert.equal(await page.locator(`[data-scroll-section="${view}"]`).isVisible(),true,`${view} header visible`);
 const expanded=async view=>await page.locator(`[data-scroll-section="${view}"]`).getAttribute('aria-expanded');
 assert.equal(await expanded('session'),'true');
 assert.equal(await expanded('insights'),'true');
 assert.equal(await expanded('models'),'true');
 assert.equal(await expanded('sessions'),'false');
 assert.equal(await expanded('requests'),'false');
 assert.equal(await page.locator('#session-status-strip').isVisible(),true,'session content visible when expanded');
 assert.equal(await page.locator('#requests-view').isVisible(),false,'requests stays collapsed by default');
 assert.equal(await page.locator('#sessions-view').isVisible(),false,'sessions stays collapsed by default');
 assert.equal(await page.locator('#insights-view').isVisible(),true,'insights open by default');
 assert.equal(await page.locator('#usage-panel-view').isVisible(),true,'models open by default');

 // 4. 展开 requests + sessions：多区同开
 await page.locator('[data-scroll-section="requests"]').click();
 assert.equal(await expanded('requests'),'true');
 assert.equal(await page.locator('#requests-view').isVisible(),true,'requests expands inline');
 assert.equal(await page.locator('#session-status-strip').isVisible(),true,'session stays visible: multi-open');
 assert.equal(await page.locator('#insights-view').isVisible(),true,'insights stays visible: multi-open');
 await page.locator('[data-scroll-section="sessions"]').click();
 assert.equal(await page.locator('#sessions-view').isVisible(),true);
 assert.equal(await page.locator('#requests-view').isVisible(),true,'requests still open after sessions expands');

 // 5. 收起 session：懒隐藏
 await page.locator('[data-scroll-section="session"]').click();
 assert.equal(await expanded('session'),'false');
 assert.equal(await page.locator('#session-status-strip').isVisible(),false,'session content hidden when collapsed');
 assert.equal(await page.locator('#session-card-stage').isVisible(),false);

 // 6. 视觉顺序：session 头在 sessions 头前，requests 在 insights 前
 const order=await page.evaluate(()=>[...document.querySelectorAll('.scroll-sec-head')].map(h=>({v:h.dataset.scrollSection,y:h.getBoundingClientRect().top})).sort((a,b)=>a.y-b.y).map(e=>e.v));
 assert.deepEqual(order,['session','sessions','requests','insights','models'],'accordion visual order matches tab order');

 // 7. 持久化：重载后布局与开合状态保留
 await page.reload();
 await page.locator('.scroll-sec-head').first().waitFor();
 assert.equal(await page.locator('.widget').getAttribute('data-layout'),'scroll','layout survives reload');
 assert.equal(await expanded('session'),'false','collapsed state survives reload');
 assert.equal(await expanded('requests'),'true','expanded state survives reload');
 assert.equal(await expanded('sessions'),'true');

 // 8. 切回 tabs：走头部布局钮（新主路径），经典行为恢复
 await page.locator('#panel-layout-toggle').click();
 await page.waitForFunction(()=>document.querySelector('.widget')?.dataset.layout==='tabs');
 assert.equal((await page.locator('#panel-layout-toggle').textContent()).trim(),'Layout: Tabs','toggle label flips back');
 assert.equal(await page.locator('.panel-view-switch').isVisible(),true,'tabs mode restores the tab bar');
 assert.equal(await page.locator('.scroll-sec-head').first().isVisible(),false);
 assert.equal(await page.locator('#session-status-strip').isVisible(),true,'session view visible in tabs mode');
 assert.equal(await page.locator('#requests-view').isVisible(),false,'non-active views hidden in tabs mode');
 await page.locator('#view-requests-tab').click();
 assert.equal(await page.locator('#requests-view').isVisible(),true,'tab switching still works');
 assert.equal(await page.locator('#insights-view').isVisible(),false,'tab switching swaps views exclusively');

 results.push({tabsDefault:true,switchToScroll:true,accordionDefaults:true,multiOpen:true,collapse:true,visualOrder:true,persistence:true,backToTabs:true});
}finally{
 console.log(JSON.stringify({checks:results,pageErrors:errors}));
 await browser.close();server.close();
 if(errors.length)process.exitCode=1;
}
