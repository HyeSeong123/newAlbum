import type { MediaItem, SavedAlbum } from "../../types/media";
import type { DiaryEntry } from "../diary/diaryModel";
import { recordDate } from "../media/recordDate";
import { noteText, type PhotoNote, type Source } from "./records";

type Target = "사진" | "앨범" | "일기" | "영상";
const normalize = (s:string)=>s.normalize("NFKC").toLowerCase();
const synonyms: Record<string,string[]> = {
  바다:["바다","바닷가","해변","해수욕장","해안"], 강아지:["강아지","반려견","댕댕이"],
  케이크:["케이크","케익","케잌"], 고양이:["고양이","반려묘"], 생일:["생일","생신"],
};
const stop = /^(예전|옛날|이전|전에|지난번|때|그때|관련|했던|한|간|갔던|찍은|찍었던|먹은|먹었던|갔다온|작성한|작성했던|적은|등록한|다녀온|만든|쓴|기록한|같이|함께|좀|줘|주세요|내|모든|있어|싶어|기억|추억|찾아|찾아줘|찾아주세요|보여|보여줘|보여주세요|검색|사진들|때의)$/;
export function parseRequest(query:string, today:string) {
  let type: Target | undefined, year="", month="", day="";
  const terms:string[][] = [];
  const registration = /등록한|등록일|가져온/.test(query);
  for (let word of normalize(query).replace(/(\d{4})[-./](\d\d?)(?:[-./](\d\d?))?/g,(_,y,m,d)=>y+"년 "+m+"월 "+(d?d+"일":""))
    .match(/[\p{L}\p{N}]+/gu) ?? []) {
    const direct = word.match(/^(사진|앨범|일기장?|동영상|영상)(?:들)?(?:을|를|이|가|만|은|는|에서|도)?$/);
    if (direct) {
      type = direct[1].startsWith("일기") ? "일기" : direct[1].endsWith("영상") ? "영상" : direct[1] as Target;
      continue;
    }
    if (stop.test(word) || word==="가져온" || word==="등록일") continue;
    if (/^(오늘|어제|그제|그저께)$/.test(word)) {
      const date = new Date(today+"T12:00:00Z");
      date.setUTCDate(date.getUTCDate()-(word==="오늘"?0:word==="어제"?1:2));
      [year,month,day]=date.toISOString().slice(0,10).split("-");
      continue;
    }
    if (word.length > 2 || /년[에의]$/.test(word)) word = word.replace(/(에서|에게|이랑|들과|들이|들을|랑|와|과|에|을|를|의)$/,"");
    if (/^(작년|지난해|재작년|올해|금년)$/.test(word)) {
      year = String(Number(today.slice(0,4))-(word==="재작년"?2:["올해","금년"].includes(word)?0:1));
      continue;
    }
    if (/^\d{4}년?$/.test(word)) { year=word.slice(0,4); continue; }
    if (/^\d{1,2}월$/.test(word)) { month=word.slice(0,-1).padStart(2,"0"); continue; }
    if (/^\d{1,2}일$/.test(word)) { day=word.slice(0,-1).padStart(2,"0"); continue; }
    if (word.length>2) word = word.replace(/(하였던|했던|했을|하던|했던날|다녀온|하고|하는|한)$/,"");
    if (word && !stop.test(word)) terms.push(Object.hasOwn(synonyms,word) ? synonyms[word] : [word]);
  }
  return {type,year,month,day,terms,registration};
}
type Hit = {kind:"media"; item: MediaItem} | Source;
export type Result = Hit & {evidence:string};
export function findRecords(query:string,today:string,items:MediaItem[],albums:SavedAlbum[],diaries:DiaryEntry[],
  notes:Map<string,PhotoNote>, names:Map<string,string[]>=new Map()) {
  const results:Result[]=[];
  const {type,year,month,day,terms,registration} = parseRequest(query,today);
  const dated = !!(year || month || day);
  if (!dated && !terms.length && !type) return results;
  function dateMatches(date:string|undefined|null) {
    return !!date && !!recordDate(date) && (!year || date.slice(0,4)===year) && (!month || date.slice(5,7)===month) && (!day || date.slice(8,10)===day);
  }
  const when=(p:MediaItem)=>registration?p.registeredAt:p.takenAt;
  const fields=(p:MediaItem)=>[p.title,p.comment,p.regionName,p.district,p.city,p.country,...(names.get(p.id)??[]),noteText(notes.get(p.id)),p.fileName];
  function add(target:Hit,date:string|undefined|null,values:Array<string|undefined>) {
    if (dated && !dateMatches(date)) return;
    const fragments:string[]=[];
    const remaining = new Set(terms);
    for (const field of values) {
      if (!remaining.size) break;
      if (!field) continue;
      const value = normalize(field);
      for (const options of remaining) {
        const word = options.find(w=>value.includes(w));
        if (!word) continue;
        remaining.delete(options);
        const at = value.indexOf(word);
        fragments.push(field.slice(Math.max(0,at-8),at+word.length+10).trim());
      }
    }
    if (!remaining.size) results.push({...target,evidence:[date?.slice(0,10),...new Set(fragments)].filter(Boolean).join(" · ")});
  }
  if (!type || type==="사진" || type==="영상") for (const item of items) {
    if (type && item.fileType!==(type==="사진"?"image":"video")) continue;
    if (!dated || dateMatches(when(item))) add({kind:"media",item},when(item),fields(item));
  }
  if (!type || type==="앨범") for (const album of albums) {
    const date = !dated || registration ? album.createdAt : album.items.find(i=>dateMatches(i.takenAt))?.takenAt
      ?? (!album.items.some(i=>i.takenAt) ? album.createdAt : undefined);
    if (dated && !dateMatches(date)) continue;
    const text = (album.contents ?? []).filter(c=>(c.kind==="CHAPTER" || c.kind==="TEXT") && !c.id.startsWith("diary-"));
    add({kind:"album",album},date,[album.title,album.description,...text.flatMap(c=>[c.title,c.body]),
      ...album.items.filter(p=>!dated || registration || dateMatches(p.takenAt)).flatMap(fields)]);
  }
  if (!type || type==="일기") for (const diary of diaries)
    add({kind:"diary",diary},diary.date,[diary.title,diary.body,diary.mood,diary.weather]);
  return results;
}
