import type { MediaItem } from "../../types/media";
import { recordDate } from "../media/recordDate";
import type { DiaryEntry } from "../diary/diaryModel";
import type { PhotoNote } from "./records";

function caption(p:MediaItem,notes:Map<string,PhotoNote>) {
  const note=notes.get(p.id);
  return [p.title,p.comment,note?.title,note?.text].find(v=>v?.trim())?.trim().split("\n")[0].slice(0,30) ?? "";
}
function keywords(p:MediaItem,notes:Map<string,PhotoNote>) {
  return new Set([...(notes.get(p.id)?.tags.split(/[,#]/) ?? []),p.title,p.comment]
    .flatMap(v=>v?.match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter(v=>!["사진","기록","색감","따뜻한","푸른","어두운","밝은"].includes(v)));
}

export function relatedPhotos(selected:MediaItem[],library:Map<string,MediaItem>,notes:Map<string,PhotoNote>) {
  const used = new Set(selected.map(i=>i.id)), dates = new Set(selected.map(i=>recordDate(i.takenAt)).filter(Boolean));
  const subjects = new Set(selected.flatMap(p=>[...keywords(p,notes)]));
  const result: {item:MediaItem; reason:string; rank:number}[]=[];
  for (const item of library.values()) {
    if (used.has(item.id) || item.fileType!=="image") continue;
    const date = recordDate(item.takenAt);
    const shared = [...keywords(item,notes)].filter(s=>subjects.has(s));
    const sameDate = date && dates.has(date);
    if (!sameDate && !shared.length) continue;
    result.push({item,reason:[sameDate ? date : "",...shared].filter(Boolean).join(" · "),rank:(sameDate?2:0)+shared.length});
  }
  return result.sort((a,b)=>b.rank-a.rank).slice(0,6);
}
export function albumIdeas(items:MediaItem[],notes:Map<string,PhotoNote>) {
  const chapters=new Map<string,string>();
  const captions:string[]=[];
  for (const item of items) {
    const date = recordDate(item.takenAt);
    const title=caption(item,notes);
    if (title && !captions.includes(title) && captions.length<3) captions.push(title);
    if (date && (!chapters.has(date) || !chapters.get(date))) chapters.set(date,title);
  }
  const labels = [...chapters].sort(([a],[b])=>a.localeCompare(b)).map(([date,title])=>[date,title].filter(Boolean).join(" · "));
  const start=labels[0]?.slice(0,10) || "";
  return {
    title:[start,captions[0] || (start ? "사진 기록" : "")].filter(Boolean).join(" · "),
    chapters:labels,
    intro:captions.length ? "‘"+captions.join("’, ‘")+"’"+(captions.length>1?"까지, 함께 모은 기록.":"을 담은 기록.") : "",
    layout:items.some(p=>p.width && p.height && p.width>p.height) ?
      "가로 사진은 한 쪽에 한두 장씩 넓게, 세로 사진은 나란히 보세요." : "같은 날의 사진을 한 쪽에 모으고, 다음 날은 새 챕터로 시작해 보세요.",
  };
}

export function journalQuestion(entry:DiaryEntry,items:Map<string,MediaItem>,notes:Map<string,PhotoNote>) {
  for (const p of entry.photos ?? []) {
    const media=items.get(String(p.id));
    const text=media && caption(media,notes);
    if (text) return "‘"+text+"’ 사진을 찍을 때 가장 먼저 눈에 들어온 건 무엇인가요?";
  }
  const words=(entry.body.trim() || entry.title.trim()).split("\n")[0].slice(0,32);
  if (words) return "‘"+words+"’에서 오래 기억하고 싶은 부분은 무엇인가요?";
  return entry.photos?.length ? "이 사진 밖에는 어떤 풍경이 있었나요?" : "오늘 하루에서 한 장면만 남긴다면 어떤 순간인가요?";
}
