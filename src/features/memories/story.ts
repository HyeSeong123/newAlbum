import { albumIntroductionText } from "../albums/albumIntroductionContent";
import { gomiAffinity } from "../characters/gomiAffinity";
import { noteText, type Source, type PhotoNote } from "./records";

export function storyText(source: Source, notes?: Map<string,PhotoNote>) {
  if (source.kind === "diary") {
    const {title,body,date} = source.diary;
    return { sections:["일기 제목: "+title.trim(), ...(body.trim() ? ["일기 내용: "+body.trim()] : [])],
      dates:"작성일 "+date, hasStory:!!body.trim() };
  }
  const {album} = source;
  const result = albumIntroductionText(album);
  const shots = new Set<string>(), registered = new Set<string>();
  for (const item of album.items) {
    if (item.fileType !== "image") continue;
    if (item.takenAt) shots.add(item.takenAt.slice(0,10));
    if (item.registeredAt) registered.add(item.registeredAt.slice(0,10));
    const text = noteText(notes?.get(item.id));
    if (text) { result.sections.push("확인한 사진 메모: "+text); result.hasStory=true; }
  }
  const range = (days:Set<string>,label:string) => {
    const sorted = [...days].filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    return sorted.length ? label+" "+sorted[0]+(sorted.length>1 ? " ~ "+sorted.at(-1) : "") : "";
  };
  return {...result,dates:[range(shots,"촬영일"),range(registered,"등록일")].filter(Boolean).join(" · ")};
}

// Rank only text the user saw. A recurring word across different pages has
// more weight than repetition in one page. Never complete an unfinished quote.
const weights: Record<string,number> = {"편지 내용":6,"일기 내용":6,"챕터 내용":5,"사진 설명":4,"앨범 설명":4,"확인한 사진 메모":3};
function highlights(sections:string[]) {
  const counts = new Map<string,number>();
  const lines = sections.map((section,index)=>{
    const cut = section.indexOf(": ");
    const label = section.slice(0,cut), body = section.slice(cut+2).trim();
    const terms = new Set(body.slice(0,600).match(/[가-힣a-zA-Z0-9]{2,}/g) ?? []);
    for (const term of terms) counts.set(term,(counts.get(term) ?? 0)+1);
    return {label,body,terms,index};
  });
  return lines.map(l=>{
    const support = [...l.terms].filter(t=>(counts.get(t) ?? 0)>1).length;
    return {...l,score:(weights[l.label] ?? 1)+Math.min(4,support)};
  }).sort((a,b)=>b.score-a.score || a.index-b.index);
}
const accents: Record<string,[string,string]> = {
  potato:["잠깐!","나, 이 대목부터 다시 볼래!"], "sweet-potato":["음.","여긴 한 번 더 읽어도 괜찮겠네."],
  orange:["헤헤!","여기서 잠깐 멈춰 볼까?"], ginkgo:["음…","이 한 줄이 오래 남는군."],
  camellia:["좋아.","이 부분은 내가 짚어 둘게."], magnolia:["저…","여기 조금 더 머물러도 돼?"],
  "sea-lavender":["가만히 읽다 보니…","여기서 잠시 쉬어 갈래?"], grape:["있잖아!","이 대목, 조금만 더 들려줄래?"],
  pear:["잠깐만.","여기 표시해 두고 싶어."], rose:["흥.","이 부분은 제법이네."],
  jujube:["흐음.","이 한 줄 뒤에는 어떤 이야기가 있을까?"], chestnut:["저기…","여긴 같이 읽고 싶어."],
  barley:["오늘의 발견!","이 대목부터 한 번 더!"], persimmon:["음.","이 부분은 천천히 음미할래."],
  peach:["뭐…","이 대목이 조금 궁금하긴 하네."],
};
const warmth = ["보여줘서 고마워.","조금 더 읽어도 돼?","다음 얘기도 궁금해.","너랑 같이 읽으니 좋다.","우리, 여기 좀 더 머물자."];
const oldVoice = ["한 줄 읽어도 되겠소?","조금 더 들려주시겠소?","그대 글에 눈길이 가는구려.","그대와 다시 읽고 싶소.","곁에 앉아 오래도록 읽겠소."];
export function respond(sections:string[],character:string,affection:number,previous:number,variant:number) {
  const level = gomiAffinity(affection);
  const lines = highlights(sections);
  if (!lines.length) return "";
  const i = previous + variant;
  const pick = lines[i % Math.min(lines.length,4)];
  const fragment = pick.body.split(/\r?\n/)[0];
  const quote = "‘"+[...fragment.slice(0,100)].slice(0,26).join("")+(fragment.length>26?"…":"")+"’";
  const again = previous>0;
  if (character === "gomi") {
    if (level<3) {
      const action = ["슬쩍 눈길만 줘요.","잠깐 시선을 멈춰요.","한참 들여다봐요."][level];
      return quote+"… "+(again?"다시 펼친 글에 ":"")+action;
    }
    return (again?"또 보여주네. ":"")+quote+"… "+(level===3
      ? (i%2?"다음 줄도 좀 볼게.":"여긴 한 번 더 볼래.")
      : (i%2?"나한테 더 들려줘.":"네 옆에서 좀 더 읽을래."));
  }
  if (character === "apple") return (again?"전에 보여 준 글이구려. ":i%2?"허허, ":"")+quote+"… "+oldVoice[level];
  const [lead,line] = accents[character] ?? ["음,","조금 더 들려줄래?"];
  return (again?"전에 보여 준 기록이네. ":lead+" ")+quote+" "+(i%2 ? warmth[level]+" "+line : line+" "+warmth[level]);
}
