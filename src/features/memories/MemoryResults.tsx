import { useEffect, useMemo, useState } from "react";
import { BookOpen, NotebookPen } from "lucide-react";
import { MediaVisual } from "../../components/MediaVisual";
import { isTauriRuntime } from "../../services/tauriMediaService";
import { loadFaceIndex } from "../people/faceService";
import { loadPets } from "../pets/petService";
import type { MediaItem } from "../../types/media";
import { findRecords } from "./search";
import { useAssistant } from "./Assistant";

async function linkedNames() {
  const names = new Map<string,string[]>();
  const add = (id:number,name:string) => {
    if (name?.trim()) names.set(String(id),[...new Set([...(names.get(String(id))??[]),name.trim()])]);
  };
  const [index,pets] = await Promise.all([loadFaceIndex().catch(()=>undefined),loadPets().catch(()=>undefined)]);
  for (const pet of pets ?? []) for (const id of pet.media_ids) add(id,pet.name);
  const persons = new Map(index?.people?.map(p=>[p.id,p.name]));
  for (const p of index?.people ?? []) for (const id of p.media_ids ?? []) add(id,p.name);
  for (const f of index?.faces ?? []) if (f.confirmed) add(f.media_id,persons.get(f.person_id) ?? "");
  return names;
}

export function MemoryResults({query,today,items,onOpen}: {
  query:string; today:string; items:MediaItem[]; onOpen:(item:MediaItem,collection:MediaItem[])=>void;
}) {
  const {albums,diaries,approved,openSource,ready} = useAssistant();
  const [names,setNames] = useState(new Map<string,string[]>());
  const [request,setRequest] = useState("");
  const [limit,setLimit] = useState(24);
  useEffect(()=>{
    let live = true;
    if (isTauriRuntime()) void linkedNames().then(m=>{if(live)setNames(m);}).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    const timer = setTimeout(()=>{setLimit(24);setRequest(query);},160);
    return ()=>clearTimeout(timer);
  },[query]);
  const hits = useMemo(()=>request && ready ? findRecords(request,today,items,albums,diaries,approved,names) : [],
    [request,ready,today,items,albums,diaries,approved,names]);
  const photos = useMemo(()=>hits.flatMap(h=>h.kind==="media" ? [h.item] : []),[hits]);
  if (!ready) return <p role="status">저장된 기록을 모두 불러와야 검색할 수 있어요.</p>;
  if (request!==query) return <p role="status">추억을 찾고 있어요.</p>;
  return <section className="memoryResults" aria-label="추억 찾기">
    <p role="status">{hits.length ? "찾은 기록 "+hits.length+"개" : "일치하는 기록이 없어요. 날짜나 기록에 남긴 단어로 찾아보세요."}</p>
    {hits.slice(0,limit).map(h=>{
      const [kind,id,title] = h.kind==="media" ? [h.item.fileType==="image"?"사진":h.item.fileType==="video"?"영상":"음성",h.item.id,h.item.title || h.item.fileName] :
        h.kind==="album" ? ["앨범",h.album.id,h.album.title] : ["일기",h.diary.id,h.diary.title];
      return <button key={h.kind+id} aria-label={kind+" · "+title+" 열기"} onClick={()=>h.kind==="media" ? onOpen(h.item,photos) : openSource(h)}>
        {h.kind==="media" ? <MediaVisual item={h.item}/> : h.kind==="album" ? <BookOpen /> : <NotebookPen />}
        <span><strong>{kind} · {title}</strong><small>{h.evidence}</small></span>
      </button>;
    })}
    {hits.length>limit && <button onClick={()=>setLimit(limit+24)}>더 보기</button>}
  </section>;
}
