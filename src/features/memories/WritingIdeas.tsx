import { useMemo, useState } from "react";
import { MediaVisual } from "../../components/MediaVisual";
import type { AlbumContent, MediaItem } from "../../types/media";
import type { DiaryEntry } from "../diary/diaryModel";
import { useAssistant } from "./Assistant";
import { albumIdeas,journalQuestion,relatedPhotos } from "./writing";

export function AlbumIdeas({items,extra,onToggle,onTitle}:{
  items:MediaItem[]; extra:MediaItem[]; onToggle:(p:MediaItem)=>void; onTitle:(title:string)=>void;
}) {
  const {enabled,items:catalog,approved}=useAssistant();
  const [open,setOpen]=useState(false);
  const related=useMemo(()=>open ? relatedPhotos(items,catalog,approved) : [],[items,catalog,approved,open]);
  if (!enabled) return null;
  const ideas=open ? albumIdeas([...items,...extra],approved) : undefined;
  return <details className="writingIdeas" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>앨범 구성 추천{extra.length ? " · 추가 "+extra.length+"장" : ""}</summary>
    {ideas && <>
      {ideas.title && <button type="button" onClick={()=>onTitle(ideas.title)}>제목으로 쓰기 · {ideas.title}</button>}
      {ideas.chapters.length>1 && <p>챕터 제안 · {ideas.chapters.slice(0,4).join(" / ")}</p>}
      <p>{ideas.layout}</p>
      {related.length>0 && <><strong>함께 담을 사진</strong><div className="relatedPhotos">
        {related.map(({item,reason})=><button type="button" key={item.id} aria-pressed={extra.some(p=>p.id===item.id)} onClick={()=>onToggle(item)}>
          <MediaVisual item={item}/><span>{item.title || item.fileName}</span><small>{reason}</small>
        </button>)}
      </div></>}
    </>}
  </details>;
}

export function PageIdeas({items,active,onChange}:{
  items:MediaItem[];active:AlbumContent;onChange:(patch:Partial<AlbumContent>)=>void;
}) {
  const {enabled,approved}=useAssistant();
  if (!enabled || (active.title.trim() && active.body.trim())) return null;
  const {chapters,intro}=albumIdeas(items,approved);
  const choices= active.kind==="CHAPTER" && !active.title.trim() ? chapters.slice(0,6) : [];
  if (!choices.length && (active.body.trim() || !intro)) return null;
  return <details className="writingIdeas">
    <summary>사진에서 글감 찾기</summary>
    {choices.map(title=><button type="button" key={title} onClick={()=>onChange({title})}>챕터 제목 · {title}</button>)}
    {!active.body.trim() && intro && <button type="button" onClick={()=>onChange({body:intro})}>소개 글 넣기 · {intro}</button>}
  </details>;
}

export function DiaryIdeas({draft}:{draft:DiaryEntry}) {
  const {enabled,items,approved}=useAssistant();
  if (!enabled) return null;
  return <details className="writingIdeas"><summary>일기 글감 찾기</summary>
    <p>{journalQuestion(draft,items,approved)}</p>
    <p>그때의 소리나 마음을 한 줄로 남겨 보세요.</p>
  </details>;
}
