import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import { modelUrl } from './model-loader.mjs';
const use=async file=>import(await modelUrl('features/memories/'+file+'.ts'));
const {findRecords}=await use('search');
const {respond,storyText}=await use('story');
const {emptyBook,introductionNote,parseBook,reconcile}=await use('records');
const {albumIdeas,relatedPhotos,journalQuestion}=await use('writing');
const {visualHints}=await use('visualHints');
const defs=JSON.parse(await readFile('src/features/characters/data/characterDefinitions.json','utf8'));
const photo=(id,title,takenAt)=>({id,title,takenAt,registeredAt:'2026-12-01',fileType:'image',fileName:'test.jpg',comment:'',filePath:'/SECRET',latitude:12.345});
const photos=[photo('1','겨울 해변','2025-02-20'),photo('2','산책','2026-12-01'),photo('3','오후',null),photo('4','바다','2026-04-30')];
const album={id:'13',title:'가족들의 봄',createdAt:'2026-04-30',description:'동해 여행',items:photos,contents:[
  {id:'c',kind:'CHAPTER',title:'출발',body:'기차에서 본 산'},
  {id:'d',kind:'TEXT',title:'짧은 편지',body:'우리 다시 오자'},
  {id:'diary-12',kind:'TEXT',title:'PRIVATE DIARY',body:'비공개'},
]};
const diary={id:12,title:'하루',body:'생일 선물',date:'2026-12-01',photos:[{id:2}]};
const note={id:'3',stamp:'2026-12-01',title:'케이크',tags:'간식',text:'',letters:'빵집'};
const notes=new Map([['3',note]]);
const search=(q,approved=notes)=>findRecords(q,'2026-12-27',photos,[album],[diary],approved,new Map([['2',['감자']]]))
  .map(h=>h.item?.id ?? h.album?.id ?? h.diary?.id);

test('Korean requests link to existing records and respect dates and approved tags',()=>{
  assert.deepEqual(search('작년에 바다에 갔던 사진 보여줘.'),['1']);
  assert.deepEqual(search('감자랑 산책했던 사진 찾아줘.'),['2']);
  assert.deepEqual(search('가족들과 여행 갔던 앨범 보여줘.'),['13']);
  assert.deepEqual(search('생일에 작성했던 일기 찾아줘.'),[12]);
  assert.deepEqual(search('예전에 먹었던 케이크 사진 찾아줘.'),['3']);
  assert.deepEqual(search('빵집 사진'),['3']);
  assert.deepEqual(search('케이크 사진',new Map()),[]);
  assert.deepEqual(search('재작년에 바다 사진'),[]);
  assert.deepEqual(search('작년에 케이크 사진'),[]);
  assert.deepEqual(search('2026년 12월 등록한 케이크 사진'),['3']);
  assert.deepEqual(search('감자랑 여행했던 사진'),[]);
  assert.deepEqual(search('산책 생일 사진'),[]);
  assert.deepEqual(search('없는 이야기'),[]);
  assert.deepEqual(search('비공개 앨범'),[]);
  assert.deepEqual(search('사과 사진'),[]);
  assert.deepEqual(search('보여줘'),[]);
});
test('introduction isolates paths, synthetic pages, coordinates and photo notes until selected',()=>{
  const src={kind:'album',album};
  const before=JSON.stringify(src);
  const text=storyText(src);
  assert.doesNotMatch(JSON.stringify(text),/SECRET|12.345|케이크|PRIVATE|비공개/);
  assert.match(text.dates,/촬영일 2025-02-20/);
  assert.match(text.dates,/등록일 2026-12-01/);
  assert.match(JSON.stringify(storyText(src,notes)),/케이크/);
  assert.equal(JSON.stringify(src),before);
  assert.doesNotMatch(JSON.stringify(storyText({kind:'diary',diary},notes)),/케이크|산책/);
});
test('all existing characters have grounded responses, five relationship tiers and new excerpts',()=>{
  const {sections}=storyText({kind:'album',album});
  const lines=[];
  for(const def of defs){
    const levels=[0,20,30,60,90].map(a=>respond(sections,def.id,a,0,0));
    assert.equal(new Set(levels).size,5,def.id);
    for(const line of levels) {
      assert.match(line,/우리 다시 오자/);
      assert.ok(line.length<85);
    }
    const repeat=respond(sections,def.id,60,1,0);
    assert.notEqual(repeat,levels[3]);
    lines.push(levels[3]);
  }
  assert.equal(new Set(lines).size,defs.length);
  assert.match(respond(sections,'apple',60,0,0),/싶소/);
  assert.match(respond(sections,'gomi',0,0,0),/눈길/);
  assert.equal(respond([],'gomi',99,0,0),'');
});
test('memories contain no copied record, match only the character and source and purge stale IDs',()=>{
  const a=introductionNote(emptyBook,{kind:'album',album},'apple');
  const d=introductionNote(emptyBook,{kind:'diary',diary},'apple');
  const book={memories:[a,d],photos:[note]};
  assert.doesNotMatch(JSON.stringify(book),/우리 다시|생일 선물|SECRET/);
  assert.equal(introductionNote(book,{kind:'album',album},'apple').count,2);
  assert.equal(introductionNote(book,{kind:'album',album},'gomi').count,1);
  assert.equal(reconcile(book,new Map(photos.map(p=>[p.id,p])),[album],[diary]),book);
  assert.deepEqual(reconcile(book,new Map(),[],[diary]),{photos:[],memories:[d]});
  assert.deepEqual(reconcile(book,new Map([['3',{...photos[2],registeredAt:'2030'}]]),[{...album,createdAt:'2030'}],[]),emptyBook);
  assert.deepEqual(parseBook(JSON.stringify(book)),book);
  assert.throws(()=>parseBook('{"photos":[],"memories":[{}]}'));
});
test('image analysis filters low scores and never assigns identity, place or feelings',()=>{
  const scores=new Float32Array(1000);scores[978]=0.8;
  const result=visualHints(new Uint8ClampedArray([255,255,255,255]),[{class:'cake',score:.97},{class:'cat',score:.1}],scores);
  assert.match(result.tags,/케이크/);assert.match(result.tags,/바닷가/);
  assert.doesNotMatch(JSON.stringify(result),/고양이|행복|제주/);
});
test('draft suggestions follow dates and existing notes without changing originals',()=>{
  const items=new Map(photos.map(p=>[p.id,p]));
  const snapshot=JSON.stringify(photos);
  assert.deepEqual(albumIdeas(photos,notes).chapters.length,3);
  assert.match(journalQuestion(diary,items,notes),/산책/);
  assert.match(journalQuestion({...diary,photos:[]},items,notes),/생일 선물/);
  const extra=photo('6','가족','2025-02-20');items.set(extra.id,extra);
  assert.deepEqual(relatedPhotos(photos,items,notes).map(r=>r.item.id),['6']);
  assert.equal(JSON.stringify(photos),snapshot);
});
test('large-library query uses only metadata',()=>{
  const many=Array.from({length:10000},(_,i)=>photo(String(i),i%100===0?'바다':'하늘','2025-04-01'));
  const start=performance.now();
  const hits=findRecords('작년에 바다에 갔던 사진 보여줘','2026-12-27',many,[],[],new Map());
  console.log('10k photo query ms',Math.round(performance.now()-start));
  assert.equal(hits.length,100);
});
