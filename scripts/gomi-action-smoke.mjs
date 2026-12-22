import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {reactionIssues} from './own-reaction-quality.mjs';
const run=promisify(execFile);
const adb=async(...args)=>(await run('adb',args,{timeout:30_000,maxBuffer:1024*1024})).stdout.trim();
export function assertOwnAssets(proof,expected){
 assert.equal(proof.modelSha256,expected.modelSha256,'Installed served model must match the source weights');
 assert.equal(proof.modelBytes,expected.modelBytes);assert.equal(proof.manifest.sha256,proof.modelSha256);assert.equal(proof.manifest.bytes,proof.modelBytes);
 assert.equal(proof.noticeSha256,expected.noticeSha256,'Installed served notice must match the source notice');
 assert.equal(proof.manifest.id,'own-character-v3');assert.equal(proof.initialization,'random');
 assert.deepEqual(proof.pretrainedParents,[]);assert.equal(proof.teacherModel,null);
}
export function assertOwnTimings(records,targetMs=1000){
 assert.ok(records.length>=1,'At least one complete visible reply is required');
 for(const record of records){
  assert.equal(record.source,'on-device','An error or fallback is not a successful fast response');
  assert.match(record.line,/[가-힣]/);assert.ok(Array.from(record.line).length<=50);
  assert.ok(record.elapsedMs>0&&record.elapsedMs<targetMs,`Full visible reaction took ${record.elapsedMs}ms (target ${targetMs}ms)`);
 }
 const sorted=records.map(row=>row.elapsedMs).sort((a,b)=>a-b);
 return {samples:records.length,p50Ms:sorted[Math.floor((sorted.length-1)*0.5)],p95Ms:sorted[Math.ceil((sorted.length-1)*0.95)],maxMs:sorted.at(-1)};
}
export function assertQuietReactions(records,targetMs=1000){
 for(const record of records){
  assert.equal(record.source,'nonverbal');assert.equal(record.line,'');
  assert.equal(record.inferenceRequested,false,'A quiet choice must not call inference');
  assert.ok(/^\d+$/.test(record.responseId||'')&&Number(record.responseId)>Number(record.previousResponseId||0),'A quiet outcome must complete a new interaction');
  assert.ok(Number.isFinite(record.affection)&&record.affection>=0&&record.affection<60);
  assert.ok(record.elapsedMs>0&&record.elapsedMs<targetMs);
 }
 return {samples:records.length,maxMs:records.length?Math.max(...records.map(row=>row.elapsedMs)):null};
}
async function installProbe(page){
 await page.evaluate(()=>{
  const original=window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
  if(window.__gomiSmokeOriginalRandom){Math.random=window.__gomiSmokeOriginalRandom;delete window.__gomiSmokeOriginalRandom;}
  window.__ownAiForbiddenCalls=[];window.__ownAiRequests=[];
  const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(message,...args){
   if(message?.input?.characterId&&Number.isFinite(message.seed))window.__ownAiRequests.push(structuredClone(message));
   return Reflect.apply(post,this,[message,...args]);
  };
  window.__TAURI_INTERNALS__.invoke=(command,args,...rest)=>{
   if(command==='generate_chat_reply'||command==='download_chat_model'){
    window.__ownAiForbiddenCalls.push(command);throw new Error('External character AI boundary was called');
   }
   return original(command,args,...rest);
  };
 });
}
export async function pressAndPaint(page,selector){
 if(await page.locator('#homeMessage').getAttribute('data-source')==='nonverbal')await page.locator('.homeMascot').evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
 else await page.locator('#homeMessage').scrollIntoViewIfNeeded();
 const record=await page.evaluate(selector=>new Promise((resolve,reject)=>{
  const before=document.querySelector('#homeMessage')?.textContent,started=performance.now();let finished=false;
  const previousResponseId=document.querySelector('#homeMessage')?.getAttribute('data-response-id')??null;
  const requestStart=window.__ownAiRequests.length;
  const dispose=()=>{finished=true;clearTimeout(timer);};
  const visible=node=>{
   if(!node)return false;
   const box=node.getBoundingClientRect(),x=box.left+box.width/2;
   return box.top>=0&&box.bottom<=innerHeight&&[box.top+2,box.top+box.height/2,box.bottom-2].every(y=>{
    const hit=document.elementFromPoint(x,y);return hit!=null&&node.contains(hit);
   });
  };
  const quietTarget=node=>node?.closest('.homeActivityDialog')?node:document.querySelector('.homeMascot');
  const check=()=>{
   if(finished)return;
   const node=document.querySelector('#homeMessage');
   const responseId=node?.getAttribute('data-response-id');
   if(node?.getAttribute('data-source')==='nonverbal'&&node.getAttribute('data-state')==='quiet'&&/^\d+$/.test(responseId||'')&&Number(responseId)>Number(previousResponseId||0)){
    const target=quietTarget(node);
    if(!visible(target)){target?.scrollIntoView({block:'center',behavior:'instant'});requestAnimationFrame(check);return;}
    requestAnimationFrame(()=>{
     if(finished)return;
     const quiet=document.querySelector('#homeMessage');
     if(quiet?.getAttribute('data-source')==='nonverbal'&&quiet.getAttribute('data-state')==='quiet'&&quiet.getAttribute('data-response-id')===responseId&&visible(quietTarget(quiet))){
      const inferenceRequested=window.__ownAiRequests.length!==requestStart;
      const elapsedMs=performance.now()-started;dispose();resolve({source:'nonverbal',line:'',elapsedMs,inferenceRequested,responseId,previousResponseId});
     }else requestAnimationFrame(check);
    });
    return;
   }
   if(node?.getAttribute('data-source')==='on-device'&&node.textContent!==before&&visible(node)){
    const candidate=node.textContent;
    requestAnimationFrame(()=>{
     if(finished)return;
     const painted=document.querySelector('#homeMessage');
     if(painted?.getAttribute('data-source')==='on-device'&&painted.textContent===candidate&&visible(painted)){
      const elapsedMs=performance.now()-started;dispose();resolve({source:'on-device',line:candidate,elapsedMs});
     }else requestAnimationFrame(check);
    });
   }else requestAnimationFrame(check);
  };
  const timer=setTimeout(()=>{dispose();reject(new Error('No complete interaction outcome within 1 second: '+document.querySelector('#homeMessage')?.textContent));},1000);
  const button=document.querySelector(selector);if(!button){dispose();reject(new Error('Missing action: '+selector));return;}button.click();
  requestAnimationFrame(check);
 }),selector);
 if(record.source==='nonverbal'){
  record.affection=await page.evaluate(async()=>(await window.__TAURI_INTERNALS__.invoke('sync_characters')).characters.find(row=>row.id==='gomi').affection);
  assertQuietReactions([record]);
 }else{
  record.request=await page.evaluate(()=>window.__ownAiRequests.at(-1));
  assert.ok(record.request,'A spoken Home action must reach the own neural Worker');
  assert.deepEqual(reactionIssues(record.request.input,record.line),[]);
 }
 assert.deepEqual(await page.evaluate(()=>window.__ownAiForbiddenCalls),[]);
 return record;
}
/** Actual installed Home -> persisted relationship/state -> own Worker -> painted line. */
export async function verifyInstalledGomiAction(page,output='test-results/android-smoke',{offline=true}={}){
 let previousAirplane,previousWifi,previousData;
 const records=[],foodBehaviour=[],invitations=[];
 try{
  if(offline){
   assert.match(await adb('get-serialno'),/^emulator-/,'Automatic radio controls are restricted to the CI emulator');
   previousAirplane=await adb('shell','settings','get','global','airplane_mode_on');
   previousWifi=await adb('shell','settings','get','global','wifi_on');previousData=await adb('shell','settings','get','global','mobile_data');
   await adb('shell','cmd','connectivity','airplane-mode','enable');
   await adb('shell','svc','wifi','disable');await adb('shell','svc','data','disable');
   assert.equal(await adb('shell','settings','get','global','airplane_mode_on'),'1');
  }
  await page.evaluate(async()=>{
   localStorage.setItem('geuruteogi.first-run-completed-v1','true');
   await window.__TAURI_INTERNALS__.invoke('sync_characters');
   await window.__TAURI_INTERNALS__.invoke('set_main_character',{id:'gomi'});
  });
  // Select entry poses in the harness. Model sampling still uses crypto seeds.
  await page.addInitScript(()=>{
   const pose=sessionStorage.getItem('gomi:smoke-pose');
   if(pose){
    window.__gomiSmokeOriginalRandom=Math.random;Math.random=()=>pose==='awake'?.1:.45;
   }
  });
  const affection=await page.evaluate(async()=>(await window.__TAURI_INTERNALS__.invoke('sync_characters')).characters.find(row=>row.id==='gomi').affection);
  if(affection<59){
   await page.evaluate(()=>{
    sessionStorage.setItem('gomi:smoke-pose','awake');
    localStorage.setItem('gamjassak:companion:v1:gomi',JSON.stringify({version:1,mood:'calm',energy:3,history:[]}));
   });
   await page.reload();
   await page.waitForSelector('.homeMascot [data-motion="avoid"]');
   await installProbe(page);
   assertQuietReactions([await pressAndPaint(page,'.homeMascot')]);
   await page.waitForFunction(()=>{
    const image=document.querySelector('.homeMascot img');
    const body=document.querySelector('.homeMascot .gomiBody');
    return image?.getAttribute('src')==='/characters/gomi/retreat-look-back.webp'&&image.naturalWidth>0&&body&&
     Math.abs(new DOMMatrixReadOnly(getComputedStyle(body).transform).a-.88)<.002;
   });
   if(output){await mkdir(output,{recursive:true});await page.locator('.homeCompanion').screenshot({path:join(output,'gomi-retreat-look-back.png')});}
   const button=name=>page.getByRole('button',{name,exact:true});
   await button('함께하기').click();
   const play=button('함께 놀기');
   for(const [action,energy] of [['walk',3],['play',2]]){
    if(action==='play'){
     await play.click();
     await button('자유 놀이').waitFor({state:'visible'});
     assert.equal(await page.getByRole('group',{name:'놀이 선택'}).getByRole('button').count(),4);
    }
    await button(action==='walk'?'함께 산책':'자유 놀이').click();
    const speech=page.locator('#homeMessage[data-source="on-device"]');
    await speech.waitFor({state:'visible',timeout:5000});
    const input=await page.evaluate(()=>window.__ownAiRequests.at(-1)?.input);
    assert.equal(input.action,action);assert.equal(input.energy,energy);
    assert.ok(input.affection<60&&!input.sleeping);
    const line=await speech.innerText();
    assert.deepEqual(reactionIssues(input,line),[]);
    invitations.push({action,energy,affection:input.affection,line});
   }
   assert.ok(await play.isDisabled(),'A tired Gomi cannot open the play picker');
   assert.equal(await page.getByRole('dialog').count(),0);
   if(output)await page.locator('.homeCompanion').screenshot({path:join(output,'gomi-guarded-play.png')});
   await button('함께 쉬기').click();
   await page.waitForSelector('[data-help="companion-play"]:enabled');
   assert.deepEqual(await page.evaluate(()=>window.__ownAiRequests.map(row=>row.input.action)),['walk','play']);
   console.log('Offline Gomi invitations and play recovery',invitations);
  }
  const reset=async energy=>{
   await page.evaluate(energy=>{
    sessionStorage.setItem('gomi:smoke-pose','sleep');
    localStorage.setItem('gamjassak:companion:v1:gomi',JSON.stringify({version:1,mood:'sleepy',energy,history:[]}));
   },energy);
   await page.reload();await page.waitForSelector('.homeMascot');
   await page.waitForFunction(()=>document.querySelector('#homeMessage')?.textContent&&!document.querySelector('#homeMessage').textContent.includes('친구를 준비하고'));
   await page.waitForSelector('.homeMascot [data-motion="sleep-curled"]');
   await installProbe(page);
  };
  await reset(1);
  for(let index=0;index<8;index++)records.push({...await pressAndPaint(page,'.homeMascot'),scenario:'sleep-touch'});
  for(const energy of [1,0]){
   await reset(energy);
   const affectionBefore=await page.evaluate(async()=>(await window.__TAURI_INTERNALS__.invoke('sync_characters')).characters.find(row=>row.id==='gomi').affection);
   await page.getByRole('button',{name:'함께하기',exact:true}).click();
   assert.ok(await page.getByRole('button',{name:'함께 놀기',exact:true}).isDisabled(),'Sleeping Gomi cannot play');
   await page.evaluate(()=>{
    window.__ownMotionTrace=[];
    const capture=()=>{
     const motion=document.querySelector('.homeMascot [data-motion]')?.getAttribute('data-motion');
     if(motion&&motion!==window.__ownMotionTrace.at(-1)?.motion)window.__ownMotionTrace.push({motion,at:performance.now()});
    };
    const observer=new MutationObserver(capture);
    observer.observe(document.querySelector('.homeMascot'),{attributes:true,subtree:true,childList:true,attributeFilter:['data-motion']});
    window.__stopOwnMotionTrace=()=>observer.disconnect();capture();
   });
   const record={...await pressAndPaint(page,'[data-help="companion-treat"]'),scenario:energy?'sleepy-snack':'exhausted-snack'};
   records.push(record);
   if(record.source==='on-device'){assert.equal(record.request.input.energy,energy);assert.equal(record.request.input.sleeping,true);assert.equal(record.request.input.action,'treat');}
   const snapshot=await page.evaluate(async()=>({memory:JSON.parse(localStorage.getItem('gamjassak:companion:v1:gomi')),
    affection:(await window.__TAURI_INTERNALS__.invoke('sync_characters')).characters.find(row=>row.id==='gomi').affection}));
   assert.equal(snapshot.memory.energy,energy,'Offering food must not pre-emptively energize a sleeper');
   assert.equal(snapshot.memory.mood,energy?'curious':'sleepy');assert.equal(snapshot.affection,affectionBefore,'Offering food must not incur a sleep-disturbance penalty');
   if(output){await mkdir(output,{recursive:true});await page.screenshot({path:join(output,energy?'gomi-food-sleepy.png':'gomi-food-exhausted.png')});}
   if(energy){
    // Validate the recording from before the click. WebView round trips or
    // screenshots can outlast transient poses even after the response paints.
    await page.waitForFunction(()=>window.__ownMotionTrace.some(row=>row.motion==='rest-front')&&
     ['avoid','cynical','idle'].includes(window.__ownMotionTrace.at(-1)?.motion),undefined,{timeout:5000});
   }
   const motionTrace=await page.evaluate(()=>{window.__stopOwnMotionTrace();return window.__ownMotionTrace;});
   const motionSequence=motionTrace.map(row=>row.motion).slice(energy?1:0);
   if(energy){assert.deepEqual(motionSequence.slice(0,2),['sleep-curled-peek','rest-front']);assert.ok(['avoid','idle','cynical'].includes(motionSequence.at(-1)));}
   else assert.deepEqual(motionSequence,['sleep-curled']);
   foodBehaviour.push({energy,source:record.source,line:record.line,elapsedMs:record.elapsedMs,motionSequence,motionTrace,memory:snapshot.memory,affectionBefore,affectionAfter:snapshot.affection});
   assert.equal(await page.getByRole('dialog').count(), 0, 'Snack reactions stay on Home');
   await page.locator('.homeDialogueSlot #homeMessage').waitFor({state:'visible'});
  }
  assert.equal(records.length,10,'All eight touches and two snack actions must complete');
  const spoken=records.filter(row=>row.source==='on-device');
  const timings=spoken.length?assertOwnTimings(spoken):null;
  const quietTimings=assertQuietReactions(records.filter(row=>row.source==='nonverbal'));
  const expectedModel=await readFile(new URL('../src/features/characters/ownAi/model.json',import.meta.url));
  const expectedNotice=await readFile(new URL('../public/notices/companion-ai-NOTICE.txt',import.meta.url));
  const proof=await page.evaluate(async()=>{
   const get=async path=>{const response=await fetch(path,{cache:'no-store'});if(!response.ok)throw new Error('Missing served APK asset: '+path);return new Uint8Array(await response.arrayBuffer());};
   const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   const decoder=new TextDecoder(),raw=await get('/character-ai/model.json'),notice=await get('/notices/companion-ai-NOTICE.txt'),model=JSON.parse(decoder.decode(raw));
   return {modelBytes:raw.length,modelSha256:await digest(raw),noticeSha256:await digest(notice),manifest:JSON.parse(decoder.decode(await get('/character-ai/manifest.json'))),
    initialization:model.provenance.initialization,pretrainedParents:model.provenance.pretrainedParents,teacherModel:model.provenance.teacherModel};
  });
  assertOwnAssets(proof,{modelBytes:expectedModel.length,modelSha256:createHash('sha256').update(expectedModel).digest('hex'),noticeSha256:createHash('sha256').update(expectedNotice).digest('hex')});
  await page.getByRole('button',{name:'AI 반응 설정',exact:true}).click();
  const setup=page.getByRole('dialog',{name:'AI 반응 설정',exact:true});
  await setup.getByRole('heading',{name:'곰고미 전용 AI가 준비됐어요',exact:true}).waitFor();assert.doesNotMatch(await setup.innerText(),/HyperCLOVA|Qwen|2\.5GB|Powered by/);
  if(output)await page.screenshot({path:join(output,'gomi-own-ai-setup.png')});
  await setup.getByRole('button',{name:'AI 반응 설정 닫기',exact:true}).click();
  const evidence={model:proof.manifest.id,modelBytes:proof.modelBytes,modelSha256:proof.modelSha256,assetProof:proof,records,timings,quietTimings,foodBehaviour,invitations,
   airplaneModeEnabled:offline,wifiAndDataDisabled:offline,externalCharacterAiCalls:[],syntheticInput:true,phonePerformanceMeasured:false,
   offlinePageReload:offline,firstInteractionAfterReloadMs:records[0].elapsedMs,homePrewarmingEnabled:true,
   scope:'Installed x86_64 emulator. Awake invitations and play recovery are checked separately on a new relationship. Timed cases cover eight sleep touches and two snack offers. These stay quiet below 60 and produce speech when bonded. No physical phone timing.'};
  if(output){await mkdir(output,{recursive:true});await writeFile(join(output,'gomi-action-smoke.json'),JSON.stringify(evidence,null,2)+'\n');}
  return evidence;
 }catch(error){
  if(output){
   await mkdir(output,{recursive:true});const requests=await page.evaluate(()=>window.__ownAiRequests||[]).catch(()=>[]);
   const motionTrace=await page.evaluate(()=>window.__ownMotionTrace||[]).catch(()=>[]);
   const response=await page.evaluate(()=>{
    const node=document.querySelector('#homeMessage'),mascot=document.querySelector('.homeMascot'),box=mascot?.getBoundingClientRect();
    return {source:node?.getAttribute('data-source'),state:node?.getAttribute('data-state'),responseId:node?.getAttribute('data-response-id'),
     viewport:{width:innerWidth,height:innerHeight},mascot:box?.toJSON(),topHit:box?document.elementFromPoint(box.left+box.width/2,box.top+2)?.tagName:null};
   }).catch(()=>null);
   await writeFile(join(output,'gomi-action-failure.json'),JSON.stringify({records,foodBehaviour,requests,motionTrace,response,error:String(error),syntheticInput:true},null,2)+'\n');
  }
  throw error;
 }finally{
  await page.evaluate(()=>{sessionStorage.removeItem('gomi:smoke-pose');if(window.__gomiSmokeOriginalRandom)Math.random=window.__gomiSmokeOriginalRandom;}).catch(()=>{});
  if(previousAirplane!=null)await adb('shell','cmd','connectivity','airplane-mode',previousAirplane==='1'?'enable':'disable');
  if(previousWifi!=null)await adb('shell','svc','wifi',previousWifi==='1'||previousWifi==='2'?'enable':'disable');
  if(previousData!=null)await adb('shell','svc','data',previousData==='1'?'enable':'disable');
 }
}
