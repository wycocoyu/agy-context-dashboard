import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {PreferencesStore} from '../../../compat/preferences.mjs';
const create=createRequire(import.meta.url)('../../../compat/i18n.cjs');
async function fixture(t) {
  const directory=await mkdtemp(join(tmpdir(),'pulse-preferences-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const file=join(directory,'preferences.json');return {directory,file,store:new PreferencesStore({file})};
}
const connect=(language,store,extra={})=>language.connectPreferences({read:()=>store.get(),write:input=>store.set(input),...extra});

test('every registered locale survives unrelated writes, restart and stale renderer cache',async t=>{
  const {file,store,directory}=await fixture(t);
  const languages=create().languages.map(item=>item.code);
  assert.equal(languages.length,12);
  assert.equal(create().language,'en');
  for(const code of languages){
    const language=create('en'),controller=connect(language,store);
    await controller.ready;await controller.choose(code);controller.dispose();
    await store.set({speedStyle:'bolt'});
    await store.set({usageGuideDismissed:true});
    const saved=await new PreferencesStore({file}).get();
    assert.equal(saved.language,code);assert.equal(saved.speedStyle,'bolt');
    const restarted=create('zh-CN'),restored=connect(restarted,new PreferencesStore({file}));
    await restored.ready;assert.equal(restarted.language,code);
    restored.sync({language:'en',revision:0});assert.equal(restarted.language,code);restored.dispose();
    assert.equal(JSON.parse(await readFile(file,'utf8')).language,code);
  }
  const before=await readFile(file,'utf8');
  for(const language of ['zh','fr-FR','pt','TR','__proto__','constructor','../en',null,{},[],12])await assert.rejects(store.set({language}));
  assert.equal(await readFile(file,'utf8'),before);
  assert.deepEqual(await readdir(directory),['preferences.json']);
});

test('Traditional choice survives fresh storage, independent guide writes and stale replies',async t=>{
  const {file,store}=await fixture(t),language=create(null),controller=connect(language,store);
  await controller.ready;await controller.choose('zh-TW');
  await store.set({languageGuideDismissed:true});await store.set({usageGuideDismissed:true});
  const saved=await new PreferencesStore({file}).get();assert.equal(saved.language,'zh-TW');
  controller.sync({language:'en',revision:0});assert.equal(language.language,'zh-TW');controller.dispose();
  const restarted=create('en'),restored=connect(restarted,new PreferencesStore({file}));await restored.ready;
  assert.equal(restarted.language,'zh-TW');assert.equal(saved.usageGuideDismissed,true);assert.equal(saved.languageGuideDismissed,true);restored.dispose();
});

test('guide dismissal survives a fresh backend without selecting a language; older preference files migrate',async t=>{
  const {file,store}=await fixture(t);
  await store.set({languageGuideDismissed:true});
  assert.deepEqual((await new PreferencesStore({file}).get()).language,null);
  assert.equal((await store.get()).languageGuideDismissed,true);
  await writeFile(file,JSON.stringify({schema:1,language:'zh-CN',revision:1}));
  assert.equal((await store.get()).languageGuideDismissed,false);
  await Promise.all([store.set({languageGuideDismissed:true}),store.set({language:'en'})]);
  assert.equal((await store.get()).language,'en');assert.equal((await store.get()).languageGuideDismissed,true);
  await assert.rejects(store.set({languageGuideDismissed:false}));
});

test('Chinese and English survive a new backend and a renderer with empty origin storage',async t=>{
  const {file,store}=await fixture(t);assert.deepEqual(await store.get(),{language:null,languageGuideDismissed:false,usageGuideDismissed:false,speedStyle:null,quotaDisplay:null,revision:0});
  const first=create(null),controller=connect(first,store);await controller.ready;await controller.toggle();
  assert.equal(first.language,'zh-CN');controller.dispose();
  const afterRestart=create(null),restored=connect(afterRestart,new PreferencesStore({file}));await restored.ready;
  assert.equal(afterRestart.language,'zh-CN');await restored.toggle();restored.dispose();
  const again=create(null);await connect(again,new PreferencesStore({file})).ready;assert.equal(again.language,'en');
  const json=JSON.parse(await readFile(file,'utf8'));assert.deepEqual(Object.keys(json).sort(),['language','languageGuideDismissed','quotaDisplay','revision','schema','speedStyle','usageGuideDismissed']);
});

test('usage onboarding completion persists independently of language and language onboarding',async t=>{
  const {file,store}=await fixture(t);
  await writeFile(file,JSON.stringify({schema:1,language:'zh-CN',languageGuideDismissed:true,revision:1}));
  assert.equal((await store.get()).usageGuideDismissed,false,'Existing users also receive the new usage explanation');
  await store.set({usageGuideDismissed:true});await store.set({language:'en'});
  const saved=await new PreferencesStore({file}).get();assert.equal(saved.usageGuideDismissed,true);assert.equal(saved.languageGuideDismissed,true);assert.equal(saved.language,'en');
  await assert.rejects(store.set({usageGuideDismissed:false}));await assert.rejects(store.set({usageGuideDismissed:'true'}));
  const fresh=await fixture(t);await fresh.store.set({usageGuideDismissed:true});const first=await fresh.store.get();assert.equal(first.language,null);assert.equal(first.languageGuideDismissed,false);
});

test('speed card style persists independently, defaults to minimal and rejects unknown styles',async t=>{
  const {file,store}=await fixture(t);
  await writeFile(file,JSON.stringify({schema:1,language:'zh-CN',languageGuideDismissed:true,revision:1}));
  const legacy=await store.get();assert.equal(legacy.speedStyle,null,'Older files have no style; renderers treat that as minimal');
  const language=create(null);assert.equal(language.normalizeSpeedStyle(legacy.speedStyle),'minimal');assert.equal(language.normalizeSpeedStyle('neon'),'minimal');assert.equal(language.normalizeSpeedStyle('cat'),'minimal');
  await store.set({speedStyle:'bolt'});await store.set({language:'en'});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.speedStyle,'bolt');assert.equal(saved.language,'en');assert.equal(saved.languageGuideDismissed,true);
  await store.set({speedStyle:'minimal'});saved=await store.get();assert.equal(saved.speedStyle,'minimal');assert.equal(saved.language,'en');
  for(const input of [{speedStyle:'neon'},{speedStyle:'cat'},{speedStyle:null},{speedStyle:''},{speedStyle:'bolt',theme:'x'}])await assert.rejects(store.set(input));
  await writeFile(file,JSON.stringify({schema:1,language:'en',speedStyle:'<script>',revision:3}));assert.equal((await store.get()).speedStyle,null,'Unknown stored styles are ignored, not trusted');
});

test('speed style controller saves choices, ignores stale polls and keeps a failed choice visible',async()=>{
  let fail=false,revision=1;const cached=[],changes=[];const language=create(null);
  const controller=language.connectSpeedStyle({initial:'bolt',cache:value=>cached.push(value),changed:value=>changes.push(value),write:async input=>{
    await new Promise(resolve=>setTimeout(resolve,2));if(fail)throw new Error('Disk unavailable');return {language:null,speedStyle:input.speedStyle,revision:++revision};
  }});
  assert.equal(controller.style,'bolt','A cached choice paints before the first preference read');
  controller.sync({language:null,speedStyle:null,revision:1});assert.equal(controller.style,'minimal');
  await controller.choose('bolt');assert.equal(controller.style,'bolt');assert.equal(controller.error,false);
  controller.sync({language:null,speedStyle:'minimal',revision:1});assert.equal(controller.style,'bolt','A stale poll cannot undo a newer choice');
  fail=true;await controller.choose('minimal');assert.equal(controller.style,'minimal');assert.equal(controller.error,true);
  controller.sync({language:null,speedStyle:'bolt',revision:99});assert.equal(controller.style,'minimal','An unsaved choice stays visible with its warning');
  fail=false;await controller.choose('minimal');assert.equal(controller.error,false);
  await controller.choose('neon');assert.equal(controller.style,'minimal');
  assert.deepEqual(cached.at(-1),'minimal');assert.ok(changes.length>=4);controller.dispose();
});

test('minimal sparkline geometry is right-aligned, bounded and ends on the latest sample',()=>{
  const language=create(null);
  assert.equal(language.minimalTrail([],{width:140,height:54}),null);
  const shape=language.minimalTrail([10,40,20,30],{width:140,height:54,top:6,bottom:2,right:4});
  assert.match(shape.line,/^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+){3}$/);assert.ok(shape.area.startsWith(shape.line)&&shape.area.endsWith('Z'));
  assert.equal(shape.end[0],136);
  const ys=[...shape.line.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(m=>Number(m[2]));
  assert.ok(ys.every(y=>y>=6&&y<=52));assert.ok(ys[1]<ys[0],'Higher speed is drawn higher');assert.equal(shape.end[1],ys.at(-1));
  const single=language.minimalTrail([25],{width:120,height:44});assert.equal(single.line,'M105.5 22.2L116 22.2','A single sample draws a short flat segment ending at the latest point');
});

test('existing browser choice migrates once; durable preference overrides stale browser storage',async t=>{
  const {store}=await fixture(t);const old=create('zh-CN');await connect(old,store).ready;
  assert.equal((await store.get()).language,'zh-CN');await store.set({language:'en'});
  const stale=create('zh-CN');await connect(stale,store).ready;assert.equal(stale.language,'en');
});

test('atomic rapid writes persist the final choice and reject unrecognized values/keys',async t=>{
  const {store,directory}=await fixture(t);
  const values=await Promise.all(['zh-CN','en','zh-CN'].map(language=>store.set({language})));
  assert.ok(values[0].revision<values[1].revision&&values[1].revision<values[2].revision);
  for(const input of [{language:'zh'},{language:'../../other'},{language:'en',file:'other'},null,[]])await assert.rejects(store.set(input));
  assert.equal((await store.get()).language,'zh-CN');assert.deepEqual(await readdir(directory),['preferences.json']);
});

test('invalid files surface errors; failed replacement leaves the existing target intact',async t=>{
  const {store,file,directory}=await fixture(t);await writeFile(file,'not JSON');await assert.rejects(store.get());
  assert.ok((await store.snapshot()).error);assert.equal(await readFile(file,'utf8'),'not JSON');
  await store.set({language:'zh-CN'});assert.equal((await store.get()).language,'zh-CN');
  const blocked=join(directory,'blocked.json');await mkdir(blocked);const failed=new PreferencesStore({file:blocked});
  await assert.rejects(failed.set({language:'en'}));assert.deepEqual(await readdir(blocked),[]);
  assert.equal((await readdir(directory)).some(name=>name.endsWith('.tmp')),false);
});

test('a delayed startup read and stale polling response cannot undo a newer selection',async()=>{
  let resolve;const language=create(null);const pending=new Promise(done=>resolve=done);
  const controller=language.connectPreferences({read:()=>pending,write:async()=>({language:'zh-CN',revision:20})});
  await controller.choose('zh-CN');resolve({language:'en',revision:1});await controller.ready;
  controller.sync({language:'en',revision:1});assert.equal(language.language,'zh-CN');
  controller.sync({language:'en',revision:21});assert.equal(language.language,'en');controller.dispose();
});

test('rapid renderer toggles serialize writes; failed save is visible and can be retried',async()=>{
  let saved=null,revision=0,fail=false;const writes=[];const language=create(null);
  const controller=language.connectPreferences({read:async()=>({language:saved,revision}),cache:()=>{throw new Error('Storage blocked');},write:async input=>{
    await new Promise(resolve=>setTimeout(resolve,5));if(fail)throw new Error('Disk unavailable');
    saved=input.language;writes.push(saved);return {language:saved,revision:++revision};
  }});await controller.ready;
  const first=controller.toggle(),second=controller.toggle(),third=controller.toggle();
  controller.sync({language:'en',revision:100});await Promise.all([first,second,third]);
  assert.deepEqual(writes,['zh-CN','en','zh-CN']);assert.equal(saved,'zh-CN');assert.equal(language.language,'zh-CN');
  fail=true;await controller.choose('en');assert.equal(language.language,'en');assert.equal(controller.error,true);assert.equal(saved,'zh-CN');
  controller.sync({language:saved,revision});assert.equal(language.language,'en');assert.equal(controller.error,true);
  fail=false;await controller.choose('en');assert.equal(controller.error,false);assert.equal(saved,'en');
});

test('usageScope persists independently, defaults cleanly and validates choices',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeUsageScope(undefined),'local');assert.equal(language.normalizeUsageScope('account'),'account');assert.equal(language.normalizeUsageScope('bad'),'local');
  await store.set({usageScope:'account'});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.usageScope,'account');assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({usageScope:'local'});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.usageScope,'local');assert.equal(saved.language,'zh-CN');
  for(const bad of [{usageScope:'all'},{usageScope:null},{usageScope:''},{usageScope:'local',extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const scopeCtrl=language.connectUsageScope({initial:'account',write:async input=>{if(fail)throw Error('io');return {language:null,usageScope:input.usageScope,revision:++revision};}});
  assert.equal(scopeCtrl.scope,'account');
  await scopeCtrl.choose('local');assert.equal(scopeCtrl.scope,'local');assert.equal(scopeCtrl.error,false);
  scopeCtrl.sync({language:null,usageScope:'account',revision:1});assert.equal(scopeCtrl.scope,'local');
  fail=true;await scopeCtrl.choose('account');assert.equal(scopeCtrl.scope,'account');assert.equal(scopeCtrl.error,true);
  scopeCtrl.dispose();
});

test('autoRelaunchDebug is omitted when unset, validates booleans, and persists independently',async t=>{
  const {file,store}=await fixture(t);
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'autoRelaunchDebug'),false);
  await store.set({language:'en'});
  assert.equal(Object.hasOwn(JSON.parse(await readFile(file,'utf8')),'autoRelaunchDebug'),false);
  for(const bad of [{autoRelaunchDebug:'true'},{autoRelaunchDebug:1},{autoRelaunchDebug:null},{autoRelaunchDebug:{}}])await assert.rejects(store.set(bad));
  await store.set({autoRelaunchDebug:true});
  assert.equal((await new PreferencesStore({file}).get()).autoRelaunchDebug,true);
  await store.set({language:'zh-CN'});
  assert.equal((await store.get()).autoRelaunchDebug,true);
  await store.set({autoRelaunchDebug:false});
  assert.equal((await new PreferencesStore({file}).get()).autoRelaunchDebug,false);
  await writeFile(file,JSON.stringify({schema:1,language:'en',autoRelaunchDebug:'yes',revision:5}));
  assert.equal(Object.hasOwn(await store.get(),'autoRelaunchDebug'),false);
});

test('stripMode persists independently, defaults to full and validates choices',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeStripMode(undefined),'full');assert.equal(language.normalizeStripMode('minimal'),'minimal');assert.equal(language.normalizeStripMode('bad'),'full');
  await store.set({stripMode:'minimal'});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.stripMode,'minimal');assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({stripMode:'full'});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.stripMode,'full');assert.equal(saved.language,'zh-CN');
  for(const bad of [{stripMode:'compact'},{stripMode:null},{stripMode:''},{stripMode:'minimal',extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectStripMode({initial:'minimal',write:async input=>{if(fail)throw Error('io');return {language:null,stripMode:input.stripMode,revision:++revision};}});
  assert.equal(ctrl.mode,'minimal');
  await ctrl.choose('full');assert.equal(ctrl.mode,'full');assert.equal(ctrl.error,false);
  ctrl.sync({language:null,stripMode:'minimal',revision:1});assert.equal(ctrl.mode,'full');
  fail=true;await ctrl.choose('minimal');assert.equal(ctrl.mode,'minimal');assert.equal(ctrl.error,true);
  ctrl.dispose();
});

test('barPlacement persists independently, defaults to inline and validates choices',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeBarPlacement(undefined),'inline');assert.equal(language.normalizeBarPlacement('footer'),'footer');assert.equal(language.normalizeBarPlacement('top'),'inline');
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'barPlacement'),false);
  await store.set({barPlacement:'footer'});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.barPlacement,'footer');assert.equal(saved.language,null);
  await store.set({barPlacement:'topbar'});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.barPlacement,'topbar');
  await store.set({language:'zh-CN'});await store.set({barPlacement:'inline'});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.barPlacement,'inline');assert.equal(saved.language,'zh-CN');
  for(const bad of [{barPlacement:'top'},{barPlacement:null},{barPlacement:''},{barPlacement:'footer',extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectBarPlacement({initial:'footer',write:async input=>{if(fail)throw Error('io');return {language:null,barPlacement:input.barPlacement,revision:++revision};}});
  assert.equal(ctrl.placement,'footer');
  await ctrl.choose('topbar');assert.equal(ctrl.placement,'topbar');assert.equal(ctrl.error,false);
  await ctrl.choose('inline');assert.equal(ctrl.placement,'inline');assert.equal(ctrl.error,false);
  ctrl.sync({language:null,barPlacement:'footer',revision:1});assert.equal(ctrl.placement,'inline');
  fail=true;await ctrl.choose('footer');assert.equal(ctrl.placement,'footer');assert.equal(ctrl.error,true);
  ctrl.dispose();
});

test('barVisualStyle persists independently, defaults to pill and validates choices',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeBarVisualStyle(undefined),'pill');assert.equal(language.normalizeBarVisualStyle('classic'),'classic');assert.equal(language.normalizeBarVisualStyle('flat'),'pill');
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'barVisualStyle'),false);
  await store.set({barVisualStyle:'classic'});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.barVisualStyle,'classic');assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({barVisualStyle:'pill'});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.barVisualStyle,'pill');assert.equal(saved.language,'zh-CN');
  for(const bad of [{barVisualStyle:'flat'},{barVisualStyle:null},{barVisualStyle:''},{barVisualStyle:'pill',extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectBarVisualStyle({initial:'classic',write:async input=>{if(fail)throw Error('io');return {language:null,barVisualStyle:input.barVisualStyle,revision:++revision};}});
  assert.equal(ctrl.style,'classic');
  await ctrl.choose('pill');assert.equal(ctrl.style,'pill');assert.equal(ctrl.error,false);
  ctrl.sync({language:null,barVisualStyle:'classic',revision:1});assert.equal(ctrl.style,'pill');
  fail=true;await ctrl.choose('classic');assert.equal(ctrl.style,'classic');assert.equal(ctrl.error,true);
  ctrl.dispose();
});

test('turnFooter is omitted when unset, defaults to true and validates booleans',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeTurnFooter(undefined),true);assert.equal(language.normalizeTurnFooter(false),false);assert.equal(language.normalizeTurnFooter('no'),true);
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'turnFooter'),false);
  await store.set({turnFooter:false});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.turnFooter,false);assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({turnFooter:true});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.turnFooter,true);assert.equal(saved.language,'zh-CN');
  for(const bad of [{turnFooter:'false'},{turnFooter:0},{turnFooter:null},{turnFooter:false,extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectTurnFooter({initial:false,write:async input=>{if(fail)throw Error('io');return {language:null,turnFooter:input.turnFooter,revision:++revision};}});
  assert.equal(ctrl.enabled,false);
  await ctrl.choose(true);assert.equal(ctrl.enabled,true);assert.equal(ctrl.error,false);
  ctrl.sync({language:null,turnFooter:false,revision:1});assert.equal(ctrl.enabled,true);
  fail=true;await ctrl.choose(false);assert.equal(ctrl.enabled,false);assert.equal(ctrl.error,true);
  ctrl.dispose();
});

test('barGithub is omitted when unset, defaults to true and validates booleans',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeBarGithub(undefined),true);assert.equal(language.normalizeBarGithub(false),false);assert.equal(language.normalizeBarGithub('no'),true);
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'barGithub'),false);
  await store.set({barGithub:false});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.barGithub,false);assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({barGithub:true});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.barGithub,true);assert.equal(saved.language,'zh-CN');
  for(const bad of [{barGithub:'false'},{barGithub:0},{barGithub:null},{barGithub:false,extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectBarGithub({initial:false,write:async input=>{if(fail)throw Error('io');return {language:null,barGithub:input.barGithub,revision:++revision};}});
  assert.equal(ctrl.enabled,false);
  await ctrl.choose(true);assert.equal(ctrl.enabled,true);assert.equal(ctrl.error,false);
  ctrl.sync({language:null,barGithub:false,revision:1});assert.equal(ctrl.enabled,true);
  fail=true;await ctrl.choose(false);assert.equal(ctrl.enabled,false);assert.equal(ctrl.error,true);
  ctrl.dispose();
});

test('estimatedCost is omitted when unset, defaults to true and validates booleans',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeEstimatedCost(undefined),true);assert.equal(language.normalizeEstimatedCost(false),false);assert.equal(language.normalizeEstimatedCost('no'),true);
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'estimatedCost'),false);
  await store.set({estimatedCost:false});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.estimatedCost,false);assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({estimatedCost:true});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.estimatedCost,true);assert.equal(saved.language,'zh-CN');
  await store.set({barGithub:false});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.estimatedCost,true,'unrelated preference writes keep the stored estimatedCost value');assert.equal(saved.barGithub,false);
  for(const bad of [{estimatedCost:'false'},{estimatedCost:0},{estimatedCost:null},{estimatedCost:false,extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectEstimatedCost({initial:false,write:async input=>{if(fail)throw Error('io');return {language:null,estimatedCost:input.estimatedCost,revision:++revision};}});
  assert.equal(ctrl.enabled,false);
  await ctrl.choose(true);assert.equal(ctrl.enabled,true);assert.equal(ctrl.error,false);
  ctrl.sync({language:null,estimatedCost:false,revision:1});assert.equal(ctrl.enabled,true);
  fail=true;await ctrl.choose(false);assert.equal(ctrl.enabled,false);assert.equal(ctrl.error,true);
  ctrl.dispose();
  for(const code of ['en','zh-CN','zh-TW','de','es','fr','ja','ko','pt-BR','ru','tr','vi']){
    const i18n=create(code);
    for(const key of ['estimatedCostToggle','estimatedCostOn','estimatedCostOff','estimatedCostSaveFailed'])assert.ok(i18n.t(key)&&i18n.t(key)!==key,`${code} has ${key}`);
  }
});

test('quotaFetch is omitted when unset, defaults to true, validates booleans and syncs controller',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);assert.equal(language.normalizeQuotaFetch(undefined),true);assert.equal(language.normalizeQuotaFetch(false),false);assert.equal(language.normalizeQuotaFetch('no'),true);
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'quotaFetch'),false);
  await store.set({quotaFetch:false});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.quotaFetch,false);assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({quotaFetch:true});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.quotaFetch,true);assert.equal(saved.language,'zh-CN');
  for(const bad of [{quotaFetch:'false'},{quotaFetch:0},{quotaFetch:null},{quotaFetch:false,extra:'x'}])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectQuotaFetch({initial:false,write:async input=>{if(fail)throw Error('io');return {language:null,quotaFetch:input.quotaFetch,revision:++revision};}});
  assert.equal(ctrl.enabled,false);
  await ctrl.choose(true);assert.equal(ctrl.enabled,true);assert.equal(ctrl.error,false);
  ctrl.sync({language:null,quotaFetch:false,revision:1});assert.equal(ctrl.enabled,true);
  fail=true;await ctrl.choose(false);assert.equal(ctrl.enabled,false);assert.equal(ctrl.error,true);
  ctrl.dispose();
});

test('autoExpandBlocks and autoExpandKinds are omitted when unset, validate subsets and sync controllers',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);
  assert.equal(language.normalizeAutoExpandBlocks(undefined),false);assert.equal(language.normalizeAutoExpandBlocks(true),true);assert.equal(language.normalizeAutoExpandBlocks('yes'),false);
  assert.deepEqual(language.normalizeAutoExpandKinds(undefined),['hooks','work','tools','commands']);
  assert.deepEqual(language.normalizeAutoExpandKinds([]),[]);
  assert.deepEqual(language.normalizeAutoExpandKinds(['thinking','hooks']),['hooks','thinking']);
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'autoExpandBlocks'),false);
  assert.equal(Object.hasOwn(initial,'autoExpandKinds'),false);
  await store.set({autoExpandBlocks:true,autoExpandKinds:['commands','hooks']});
  let saved=await new PreferencesStore({file}).get();assert.equal(saved.autoExpandBlocks,true);assert.deepEqual(saved.autoExpandKinds,['hooks','commands']);assert.equal(saved.language,null);
  await store.set({language:'zh-CN'});await store.set({autoExpandBlocks:false,autoExpandKinds:[]});
  saved=await new PreferencesStore({file}).get();assert.equal(saved.autoExpandBlocks,false);assert.deepEqual(saved.autoExpandKinds,[]);assert.equal(saved.language,'zh-CN');
  const cached=await store.get();cached.autoExpandKinds.push('mutated');assert.deepEqual((await store.get()).autoExpandKinds,[],'returned kind arrays are defensive copies');
  for(const bad of [
    {autoExpandBlocks:'true'},{autoExpandBlocks:1},{autoExpandBlocks:null},
    {autoExpandKinds:'hooks'},{autoExpandKinds:null},{autoExpandKinds:['hooks','hooks']},{autoExpandKinds:['hooks','unknown']},{autoExpandKinds:[{}]},
    {autoExpandBlocks:true,extra:'x'},
  ])await assert.rejects(store.set(bad));
  let revision=1,fail=false;
  const ctrl=language.connectAutoExpandBlocks({initial:true,write:async input=>{if(fail)throw Error('io');return {language:null,autoExpandBlocks:input.autoExpandBlocks,revision:++revision};}});
  assert.equal(ctrl.enabled,true);
  await ctrl.choose(false);assert.equal(ctrl.enabled,false);assert.equal(ctrl.error,false);
  ctrl.sync({language:null,autoExpandBlocks:true,revision:1});assert.equal(ctrl.enabled,false);
  fail=true;await ctrl.choose(true);assert.equal(ctrl.enabled,true);assert.equal(ctrl.error,true);
  ctrl.dispose();

  revision=1;fail=false;
  const writes=[];const kindCtrl=language.connectAutoExpandKinds({write:async input=>{writes.push(input.autoExpandKinds);if(fail)throw Error('io');return {language:null,autoExpandKinds:input.autoExpandKinds,revision:++revision};}});
  assert.deepEqual(kindCtrl.kinds,['hooks','work','tools','commands']);
  await kindCtrl.choose(['thinking','commands']);assert.deepEqual(kindCtrl.kinds,['commands','thinking']);assert.deepEqual(writes.at(-1),['commands','thinking']);assert.equal(kindCtrl.error,false);
  kindCtrl.sync({language:null,autoExpandKinds:['hooks'],revision:1});assert.deepEqual(kindCtrl.kinds,['commands','thinking'],'A stale poll cannot undo a newer choice');
  fail=true;await kindCtrl.choose([]);assert.deepEqual(kindCtrl.kinds,[]);assert.equal(kindCtrl.error,true);
  await kindCtrl.choose(['hooks','hooks']);assert.deepEqual(kindCtrl.kinds,[],'Invalid duplicate input is rejected without changing state');
  kindCtrl.dispose();
});

test('runtime preference bridges whitelist sidebarDashboard, quotaFetch, quotaForecast and auto-expand preferences alongside PreferencesStore',async t=>{
  const {file,store}=await fixture(t);
  await store.set({sidebarDashboard:false,quotaFetch:false,quotaForecast:true,autoExpandBlocks:true,autoExpandKinds:['thinking']});
  const saved=await new PreferencesStore({file}).get();
  assert.equal(saved.sidebarDashboard,false);assert.equal(saved.quotaFetch,false);assert.equal(saved.quotaForecast,true);assert.equal(saved.autoExpandBlocks,true);assert.deepEqual(saved.autoExpandKinds,['thinking']);

  for(const rel of ['../../../compat/ipc-host.cjs','../../../compat/runtime-ui.mjs','../../../compat/preferences.mjs']){
    const src=await readFile(new URL(rel,import.meta.url),'utf8');
    for(const key of ['sidebarDashboard','quotaFetch','quotaForecast','autoExpandBlocks','autoExpandKinds']){
      assert.ok(src.includes(`'${key}'`),`${rel} should whitelist ${key}`);
    }
  }
  const inlineSrc=await readFile(new URL('../../../compat/inline-widget.cjs',import.meta.url),'utf8');
  assert.ok(inlineSrc.includes("sidebarDashboard.error?t('sidebarDashboardSaveFailed')"));
  assert.ok(inlineSrc.includes("autoExpandBlocks.error?t('autoExpandBlocksSaveFailed')"));
  assert.ok(inlineSrc.includes("autoExpandKinds.error?t('autoExpandKindsSaveFailed')"));
});

test('PreferencesStore ignores legacy compactAdvisor field on disk and preserves backward compatibility',async t=>{
  const {file,store}=await fixture(t);
  const {writeFile}=await import('node:fs/promises');
  await writeFile(file,JSON.stringify({schema:1,language:'zh-CN',compactAdvisor:true,revision:5})+'\n','utf8');
  const loaded=await new PreferencesStore({file}).get();
  assert.equal(loaded.language,'zh-CN');
  assert.equal(loaded.revision,5);
  assert.equal(Object.hasOwn(loaded,'compactAdvisor'),false);
  const updated=await store.set({quotaFetch:false});
  assert.equal(updated.quotaFetch,false);
  assert.equal(updated.language,'zh-CN');
  assert.equal(Object.hasOwn(updated,'compactAdvisor'),false);
  const savedOnDisk=JSON.parse(await readFile(file,'utf8'));
  assert.equal(Object.hasOwn(savedOnDisk,'compactAdvisor'),false);
});

test('removed thinkingStatus, thinkingLoader, and activityMiniGame keys are rejected on write and ignored in legacy files',async t=>{
  const {file,store}=await fixture(t);
  await writeFile(file,JSON.stringify({schema:1,language:'zh-CN',thinkingStatus:true,thinkingLoader:'fish',activityMiniGame:'blocks',revision:1}));
  const loaded=await new PreferencesStore({file}).get();
  assert.equal(loaded.language,'zh-CN');
  for(const key of ['thinkingStatus','thinkingLoader','activityMiniGame']){
    assert.equal(Object.hasOwn(loaded,key),false);
  }
  for(const bad of [
    {thinkingStatus:true},
    {thinkingLoader:'fish'},
    {activityMiniGame:'blocks'},
  ])await assert.rejects(store.set(bad));
  for(const rel of ['../../../compat/ipc-host.cjs','../../../compat/runtime-ui.mjs','../../../compat/preferences.mjs']){
    const src=await readFile(new URL(rel,import.meta.url),'utf8');
    for(const key of ['thinkingStatus','thinkingLoader','activityMiniGame']){
      assert.equal(src.includes(`'${key}'`),false,`${rel} should not whitelist removed key ${key}`);
    }
  }
});


test('quotaForecast is a default-on boolean that validates strictly and persists independently',async t=>{
  const {file,store}=await fixture(t);
  const language=create(null);
  assert.equal(language.normalizeQuotaForecast(undefined),true);
  assert.equal(language.normalizeQuotaForecast(true),true);
  assert.equal(language.normalizeQuotaForecast(false),false);
  assert.equal(language.normalizeQuotaForecast('yes'),true);
  const initial=await store.get();
  assert.equal(Object.hasOwn(initial,'quotaForecast'),false);
  await store.set({language:'en'});
  assert.equal(Object.hasOwn(JSON.parse(await readFile(file,'utf8')),'quotaForecast'),false);
  for(const bad of [{quotaForecast:'true'},{quotaForecast:1},{quotaForecast:0},{quotaForecast:null},{quotaForecast:{}},{quotaForecast:true,handoff:true},{quotaForecast:false,handoffSkill:true}])await assert.rejects(store.set(bad));
  await store.set({quotaForecast:true});
  assert.equal((await new PreferencesStore({file}).get()).quotaForecast,true);
  await store.set({language:'zh-CN'});
  assert.equal((await store.get()).quotaForecast,true);
  await store.set({quotaForecast:false});
  assert.equal((await new PreferencesStore({file}).get()).quotaForecast,false);
  await writeFile(file,JSON.stringify({schema:1,language:'en',quotaForecast:'yes',revision:5}));
  assert.equal(Object.hasOwn(await store.get(),'quotaForecast'),false);
  let revision=1,fail=false;
  const ctrl=language.connectQuotaForecast({initial:null,write:async input=>{if(fail)throw Error('io');return {language:null,quotaForecast:input.quotaForecast,revision:++revision};}});
  assert.equal(ctrl.enabled,true);
  await ctrl.choose(false);assert.equal(ctrl.enabled,false);assert.equal(ctrl.error,false);
  ctrl.sync({language:null,quotaForecast:true,revision:1});assert.equal(ctrl.enabled,false);
  fail=true;await ctrl.choose(true);assert.equal(ctrl.enabled,true);assert.equal(ctrl.error,true);
  ctrl.dispose();
});

test('deprecated handoff experiment keys are rejected and never read back or rewritten',async t=>{
  const {file}=await fixture(t);
  await writeFile(file,JSON.stringify({schema:1,language:'en',quotaForecast:true,handoff:true,handoffSkill:true,revision:3})+'\n','utf8');
  const store=new PreferencesStore({file});
  const initial=await store.get();
  assert.equal(initial.quotaForecast,true);
  for(const key of ['handoff','handoffSkill'])assert.equal(Object.hasOwn(initial,key),false);
  for(const key of ['handoff','handoffSkill'])await assert.rejects(store.set({[key]:true}));
  const saved=await store.set({language:'zh-CN'});assert.equal(saved.language,'zh-CN');
  const raw=JSON.parse(await readFile(file,'utf8'));
  assert.equal(raw.quotaForecast,true);
  for(const key of ['handoff','handoffSkill'])assert.equal(Object.hasOwn(raw,key),false);
});
