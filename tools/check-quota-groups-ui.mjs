// Exercise actual panel/inline renderers with distinct balances, opaque quota
// IDs and changing host names. No account or installed host is accessed.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {strict as assert} from 'node:assert';
import {createRequire} from 'node:module';
import {panelPageSource,panelAppSource} from '../sidecars/panel/panel-source.mjs';
import {trajectoryMetrics} from '../sidecars/panel/metrics.mjs';
const repo=join(dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(import.meta.url);
const preview=process.argv.includes('--preview'),createTheme=require('../compat/theme.cjs');
const {isLanguage}=require('../compat/i18n.cjs')();
const sources=await Promise.all(['i18n.cjs','theme.cjs','inline-widget.cjs'].map(name=>readFile(join(repo,'compat',name),'utf8')));
const extract=s=>s.slice(s.indexOf('module.exports = ')+17).trim().replace(/;$/,'');
const ideSurface=extract(await readFile(join(repo,'ide/surface.cjs'),'utf8'));
const bundle=`window.__agPulseI18nFactory=(${extract(sources[0])});window.__agPulseThemeFactory=(${extract(sources[1])});(${extract(sources[2])})();`;
let prefs={language:'en',languageGuideDismissed:true,quotaForecast:true,revision:1};
const quota=(id,name,value,weeklyOnly=false)=>({id,name,windows:Object.fromEntries(['5h','weekly'].map(key=>[key,weeklyOnly&&key==='5h'?{available:false}:{available:true,remaining:value,resetAt:new Date(Date.now()+(key==='weekly'?604800000:3600000)).toISOString()}]))});
let groups,model,degradedError=null;const reset=()=>{groups=[quota('gemini','Gemini',.8),quota('gemini-argon-wtu','Gemini 4 Argon',.2,true),quota('3p','Claude / GPT',.6)];model='Gemini 4 Argon';degradedError=null;};reset();
const sample=()=>({connection:'live',groups,quotaError:degradedError,quotaUpdatedAt:new Date().toISOString(),preferences:prefs,
 speed:trajectoryMetrics({trajectory:{cascadeId:'11111111-1111-1111-1111-111111111111',steps:[{type:'USER_INPUT'}],generatorMetadata:[{chatModel:{modelDisplayName:model,streamingDuration:'2.4s',timeToFirstToken:'.4s',usage:{messageId:'quota-preview',inputTokens:800,cacheReadTokens:200,outputTokens:100,responseOutputTokens:100,cacheWriteTokens:0,apiProvider:'API_PROVIDER_GOOGLE_GEMINI'},chatStartMetadata:{contextWindowMetadata:{estimatedTokensUsed:20000,maxContextTokens:100000}}}}]}})});
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/metrics'||path==='/api/preferences'){
  if(path==='/api/preferences'&&req.method==='POST'){
   let body='';for await(const chunk of req){body+=chunk;if(body.length>4096){res.writeHead(413);res.end();return;}}
   try{const value=JSON.parse(body);if(isLanguage(value.language))prefs={...prefs,language:value.language,revision:prefs.revision+1};}catch{res.writeHead(400);res.end();return;}
  }
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(path==='/api/metrics'?sample():prefs));return;
 }
 if(path==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(panelAppSource());return;}
 if(path==='/styles.css'){res.setHeader('Content-Type','text/css');res.end(await readFile(join(repo,'sidecars/panel/styles.css')));return;}
 if(path==='/theme.css'){res.setHeader('Content-Type','text/css');res.end(createTheme().css(':root'));return;}
 if(path==='/preload.js'){res.end('');return;}
 res.setHeader('Content-Type','text/html;charset=utf-8');
 if(path==='/panel'){res.end(panelPageSource().replace('</head>',preview?'<style>:root{--background:#201b18;--foreground:#f4e8df;--primary:#db8e59}</style></head>':'</head>'));return;}
 const ide=path==='/ide',id='11111111-1111-1111-1111-111111111111';
 const before=ide?'<section class="antigravity-agent-side-panel"><div class="composer" id="antigravity.agentSidePanelInputBox">':'<section class="composer">',after=ide?'</div></section>':'</section>';
 const surface=ide?`const box=document.getElementById('antigravity.agentSidePanelInputBox'),owner={props:{cascadeId:'${id}'},__k:[]},vnode={type:'div',__e:box,props:{id:box.id},__:owner,__k:[]};owner.__k=[vnode];document.querySelector('.antigravity-agent-side-panel').__k=owner;window.__agPulseSurface=(${ideSurface})();`:'';
 res.end(`<!doctype html><meta charset="utf-8"><style>body{margin:20px;background:#17181c;color:#eee;font:14px Arial}.composer{margin-top:240px;padding:16px;border:1px solid #555}.editor{height:55px}.actions{display:flex;gap:8px;align-items:center}button{height:30px;white-space:nowrap}.controls{margin-left:auto}</style>${before}<div class="editor" contenteditable="true" role="${ide?'combobox':'textbox'}"></div><div class="actions"><button data-testid="model-selector-trigger" aria-label="Choose model">Gemini 4 Argon</button><div class="controls"><button>＋</button></div></div>${after}<script>history.replaceState({},'', '/c/${id}');window.agPulseHost={getMetrics:()=>fetch('/api/metrics').then(r=>r.json()),getPreferences:async()=>(${JSON.stringify(prefs)}),setPreferences:async x=>x,report:()=>{}};${surface}${bundle}</script>`);
});
await new Promise(resolve=>server.listen(preview?17919:0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
if(preview){console.log('PR #28 preview (synthetic quota data): '+base+'/panel');await new Promise(()=>{});}
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch(process.platform==='win32'&&!process.env.CI?{channel:'msedge',headless:true}:{headless:true});
const errors=[],results=[];
try{
 for(const mode of ['panel','inline','ide']){
  reset();const page=await browser.newPage({viewport:{width:1000,height:800}});page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/'+mode);
  await page.locator('[data-card="quota"]').first().click();
  const scope=mode!=='panel'?page.locator('#ag-pulse-status-bar'):page.locator('.widget');
  const refresh=async()=>{if(mode!=='panel')await page.locator('[data-testid="model-selector-trigger"]').evaluate((e,value)=>e.textContent=value,model);if(mode==='panel')await scope.locator('#refresh-button').click();else await scope.evaluate(el=>el.shadowRoot.querySelector('.refresh').click());};
  const balance=scope.locator('#week-balance'),five=scope.locator(mode==='panel'?'#five-details':'#five-quota-section');
  await balance.filter({hasText:'20.0%'}).waitFor();
  assert.equal(await five.isVisible(),false,'A weekly-only group has no invented five-hour card');
  assert.match(await scope.locator(mode==='panel'?'#week-quota-title':'#week-quota-title').textContent(),/Argon/);
  assert.equal(await scope.locator(mode==='panel'?'#panel-quota-pace':'#quota-pace').isVisible(),true,'The predictive pace badge is visible when quota forecast is enabled');
  assert.equal(await scope.locator('#week-pace-tick').count(),0,'The time-pace tick should not exist');
  const paceLeft=async id=>parseFloat(await scope.locator(id).evaluate(e=>e.style.left));
  assert.equal(await scope.locator('#week-pace').isVisible(),true,'The weekly track carries an in-track cycle pace marker');
  assert.ok(Math.abs(await paceLeft('#week-pace')-100)<1,'A just-reset weekly cycle puts the remaining-mode marker at the right edge');
  assert.equal(await scope.locator('#week-pace').evaluate(e=>getComputedStyle(e).width),'1.5px','The pace marker is a 1.5px hairline');
  assert.match(await scope.locator('#week-track').getAttribute('title')||'',/\d/,'The marker explains how much of the cycle has elapsed');
  if(mode!=='ide'){
   const countdownBefore=await scope.locator('#week-countdown').textContent();
   assert.match(countdownBefore,/^\d+d \d+h \d+m$|^\d+h \d+m$/);
   await scope.locator('[data-quota-reset-mode="exact"]').first().click();
   await page.waitForFunction(()=>{const root=document.getElementById('ag-pulse-status-bar')?.shadowRoot||document;return !/\d+d \d+h/.test(root.getElementById('week-countdown')?.textContent||'');});
   const plainExact=await scope.locator('#week-countdown').textContent();
   assert.match(plainExact,/^\d\d.\d\d.{0,3}\d\d:\d\d$/,'Plain exact reset mode shows the bare reset moment instead of a countdown');
   assert.doesNotMatch(plainExact,/GMT|UTC/,'Plain exact reset mode carries no zone label');
   await scope.locator('[data-quota-reset-mode="exact-tz"]').first().click();
   await page.waitForFunction(()=>{const root=document.getElementById('ag-pulse-status-bar')?.shadowRoot||document;return /UTC[+-]\d/.test(root.getElementById('week-countdown')?.textContent||'');});
   const labeledExact=await scope.locator('#week-countdown').textContent();
   assert.match(labeledExact,/UTC[+-]\d{1,2}(:\d\d)?/,'Exact+zone reset mode shows the reset moment with a UTC offset label');
   assert.doesNotMatch(labeledExact,/GMT/,'Rendered zone labels use UTC terminology');
   await scope.locator('[data-quota-reset-tz="Asia/Shanghai"]').first().click();
   await page.waitForFunction(()=>{const root=document.getElementById('ag-pulse-status-bar')?.shadowRoot||document;return /UTC\+8/.test(root.getElementById('week-countdown')?.textContent||'');});
   assert.match(await scope.locator('#week-countdown').textContent(),/UTC\+8/,'Beijing override pins exact reset times to UTC+8 regardless of system zone');
   await scope.locator('[data-quota-reset-tz=""]').first().click();
   await page.waitForFunction(()=>{const root=document.getElementById('ag-pulse-status-bar')?.shadowRoot||document;return !/UTC\+8/.test(root.getElementById('week-countdown')?.textContent||'')||Intl.DateTimeFormat().resolvedOptions().timeZone==='Asia/Shanghai';});
   await scope.locator('[data-quota-reset-mode="exact"]').first().click();
   await page.waitForFunction(()=>{const root=document.getElementById('ag-pulse-status-bar')?.shadowRoot||document;return !/UTC[+-]\d/.test(root.getElementById('week-countdown')?.textContent||'')&&!/\d+d \d+h/.test(root.getElementById('week-countdown')?.textContent||'');});
   await scope.locator('[data-quota-bar-mode="used"]').first().click();
   await page.waitForFunction(()=>{const root=document.getElementById('ag-pulse-status-bar')?.shadowRoot||document;return parseFloat(root.getElementById('week-pace')?.style.left)<1;});
   await scope.locator('[data-quota-bar-mode="remaining"]').first().click();
   await scope.locator('[data-quota-reset-mode="countdown"]').first().click();
   await page.waitForFunction(()=>{const root=document.getElementById('ag-pulse-status-bar')?.shadowRoot||document;return /\d+d \d+h|\d+h \d+m/.test(root.getElementById('week-countdown')?.textContent||'');});
  }
  assert.equal(await scope.locator('#five-projected-fill').count(),0,'The hatched five-hour forecast segment was removed');
  assert.equal(await scope.locator('#week-projected-fill').count(),0,'The hatched weekly forecast segment was removed');
  const [contextBg,quotaAccentBg]=await scope.evaluate(el=>{const host=el.shadowRoot||el,read=v=>{const p=document.createElement('span');p.style.color=`var(${v})`;host.append(p);const c=getComputedStyle(p).color;p.remove();return c;};return [read('--pulse-context-accent'),read('--pulse-quota-accent')];});
  assert.equal(await scope.locator('#context-fill').evaluate(e=>getComputedStyle(e).backgroundColor),contextBg,'Context bar uses muted slate-blue context accent');
  assert.notEqual(contextBg,quotaAccentBg,'Context occupancy and quota balance bars keep distinct luminance');
  assert.equal(await scope.locator('#week-fill').evaluate(e=>getComputedStyle(e).backgroundColor),quotaAccentBg,'Forecast exhaustion keeps the solid quota accent bar color');
  assert.equal(await scope.locator('#week-forecast').isVisible(),true);
  if(mode==='panel'){
   assert.equal(await scope.locator('#quota-group').inputValue(),'gemini-argon-wtu');
   assert.equal(await scope.locator('#quota-overview,#five-summary,#week-summary').count(),0);
   assert.match(await scope.locator('#panel-group-name').textContent(),/Gemini \(Argon\)/);
   assert.match(await scope.locator('#panel-quota-siblings').textContent(),/Claude/);
   assert.equal(await scope.locator('#panel-quota-siblings .quota-sibling').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)','Collapsed sibling rows default to transparent');
   const sibBg=await scope.locator('#panel-quota-siblings .sibling-bar i').first().evaluate(e=>getComputedStyle(e).backgroundColor);
   assert.notEqual(sibBg,'rgb(89, 101, 117)','Sibling bar uses soft accent blue instead of muted gray');
  }else{
   assert.match(await scope.locator('#active-group-name').textContent(),/Gemini \(Argon\)/);
   assert.match(await scope.locator('#quota-siblings').textContent(),/Claude/);
   assert.equal(await scope.locator('#quota-siblings .quota-sibling').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)','Collapsed sibling rows default to transparent');
   const sibBg=await scope.locator('#quota-siblings .sibling-bar i').first().evaluate(e=>getComputedStyle(e).backgroundColor);
   assert.ok(sibBg.startsWith('rgba(')||sibBg.startsWith('color(')||sibBg!==quotaAccentBg,'Sibling bar uses translucent soft accent tint');
  }
  groups.reverse();model='Gemini Flash';await refresh();await balance.filter({hasText:'80.0%'}).waitFor();
  assert.equal(await five.isVisible(),true);
  model='Gemini 4 Argon';groups=groups.filter(g=>g.id!=='gemini-argon-wtu');await refresh();await balance.filter({hasText:'80.0%'}).waitFor();
  assert.equal(await five.isVisible(),true,'An account with only shared Gemini quota keeps its own windows');
  groups.push(quota('opaque','Premium quota',.3,true));await refresh();await balance.filter({hasText:'80.0%'}).waitFor();
  groups.at(-1).name='Gemini 4 Argon';await refresh();await balance.filter({hasText:'30.0%'}).waitFor();
  assert.equal(await five.isVisible(),false);
  groups.at(-1).windows.weekly.remaining=.15;await refresh();await balance.filter({hasText:'15.0%'}).waitFor();
  assert.equal(await scope.locator('#week-fill').evaluate(e=>getComputedStyle(e).backgroundColor),quotaAccentBg,'Remaining 15% keeps the solid quota accent bar color');
  groups.at(-1).windows.weekly.remaining=0;await refresh();await balance.filter({hasText:'0.0%'}).waitFor();
  assert.equal(await five.isVisible(),false,'Exhausted weekly quota must not fall back to shared Gemini');
  const dangerBg=await scope.evaluate(el=>{const host=el.shadowRoot||el,probe=document.createElement('span');probe.style.color='var(--pulse-danger)';host.append(probe);const c=getComputedStyle(probe).color;probe.remove();return c;});
  assert.equal(await scope.locator('#week-fill').evaluate(e=>getComputedStyle(e).backgroundColor),dangerBg,'Critically low (<5%) quota turns danger red');
  groups.at(-1).windows.weekly={...groups.at(-1).windows.weekly,disabled:true,remaining:1};await refresh();
  await balance.filter({hasText:'Quota unavailable'}).waitFor();
  assert.equal(await scope.locator('#week-track').getAttribute('aria-valuenow'),null);
  assert.equal(await scope.locator(mode==='panel'?'#panel-quota-pace':'#quota-pace').isVisible(),false,'The predictive pace badge stays hidden for disabled quota');
  assert.equal(await scope.locator('#week-projected-fill').count(),0);
  assert.equal(await scope.locator('#week-forecast').isVisible(),false);
  assert.equal(await five.isVisible(),false);
  groups.at(-1).windows.weekly.disabled=false;await refresh();await balance.filter({hasText:'100.0%'}).waitFor();
  if(mode==='panel'){
   assert.equal(await scope.locator('#quota-group option[value="opaque"]').textContent(),'Gemini (Argon)');
   await scope.locator('#panel-quota-siblings [data-group="gemini"]').click();
   await balance.filter({hasText:'80.0%'}).waitFor();
   assert.match(await scope.locator('#panel-quota-siblings [data-group="opaque"]').textContent(),/Gemini \(Argon\)/);
   await refresh();await balance.filter({hasText:'80.0%'}).waitFor();
   model='Claude Sonnet';await refresh();await balance.filter({hasText:'60.0%'}).waitFor();
   assert.match(await scope.locator('#panel-group-name').textContent(),/Claude/);
  }else{
   await scope.locator('#quota-siblings [data-group="gemini"]').click();
   await balance.filter({hasText:'80.0%'}).waitFor();
   assert.equal(await scope.locator('#quota-siblings [data-group="opaque"] .sibling-name').textContent(),'Gemini (Argon)');
   await refresh();await balance.filter({hasText:'80.0%'}).waitFor();
   await page.locator('[data-testid="model-selector-trigger"]').evaluate(e=>e.textContent='Claude Sonnet');
   await balance.filter({hasText:'60.0%'}).waitFor();
   assert.match(await scope.locator('#active-group-name').textContent(),/Claude/);
   assert.equal(await scope.locator('#quota-siblings .quota-sibling').count(),2);
  }
  groups=[];degradedError='Antigravity 会话缺少账户身份，重启应用即可恢复额度显示';await refresh();
  assert.equal(await page.locator('[data-card="quota"]').first().isVisible(),true,'A degraded session keeps the quota chip visible instead of hiding it');
  results.push({mode,weeklyOnly:true,zeroDoesNotFallBack:true,sharedGeminiFallback:true,opaqueIds:true,modelSwitch:true,sameIdLabelRefresh:true,liveModelSwitchOverridesPreview:true,degradedKeepsChip:true});await page.close();
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({results,pageErrors:errors}));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
