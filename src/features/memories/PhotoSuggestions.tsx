import { useEffect, useRef, useState } from "react";
import type { MediaItem } from "../../types/media";
import { useAssistant } from "./Assistant";
import type { PhotoNote } from "./records";
import type { Suggestion } from "./photoAnalysis";

function blank(item:MediaItem):PhotoNote {
  return {id:item.id,stamp:item.registeredAt ?? "",title:"",text:"",tags:"",letters:""};
}

export function PhotoSuggestions({item,useTitle}: {item: MediaItem; useTitle:(value:string)=>void}) {
  const {approved,savePhoto,error,ready} = useAssistant();
  const saved = approved.get(item.id);
  const [draft,setDraft] = useState(()=>saved ?? blank(item));
  const [candidate,setCandidate] = useState<Suggestion>();
  const [notice,setNotice] = useState("");
  const [running,setRunning] = useState("");
  const task = useRef<AbortController | undefined>(undefined);
  useEffect(()=>()=>{task.current?.abort();task.current=undefined;},[]);
  function cancel(message:string) {
    task.current?.abort(); task.current=undefined;
    setRunning(""); setNotice(message);
  }
  async function suggest(letters:boolean) {
    if (task.current) return;
    const controller = new AbortController();
    task.current=controller;
    setCandidate(undefined);
    setRunning(letters?"글자를 읽고 있어요.":"사진을 살펴보고 있어요.");
    setNotice("");
    const timer=setTimeout(()=>{
      if(task.current===controller) cancel("시간이 오래 걸려 멈췄어요. 다시 시도해 주세요.");
    },25000);
    try {
      const {analyze}=await import("./photoAnalysis");
      const next = await analyze(item,letters,controller.signal);
      if(task.current!==controller) return;
      if (!Object.values(next).some(Boolean)) setNotice(letters?"뚜렷한 글자를 찾지 못했어요.":"확실히 알아본 내용이 없어요.");
      else setCandidate(next);
    } catch {
      if(task.current===controller) setNotice("이 사진을 읽지 못했어요. 다른 사진을 선택하거나 다시 시도해 주세요.");
    } finally {
      clearTimeout(timer);
      if(task.current===controller){task.current=undefined;setRunning("");}
    }
  }
  return <details className="photoSuggestions">
    <summary>사진 설명·태그와 글자 찾기</summary>
    <p>이 사진 한 장만 기기에서 살펴봐요. 메모를 저장하면 추억 찾기에 쓰여요.</p>
    {running ? <><span role="status">{running}</span><button type="button" onClick={()=>cancel("분석을 취소했어요.")}>분석 취소</button></> :
      <><button type="button" onClick={()=>void suggest(false)}>설명과 태그 추천</button>
        <button type="button" onClick={()=>void suggest(true)}>글자 읽기</button></>}
    {candidate && <div className="photoCandidate">
      <strong>추천 내용</strong>
      <p>{candidate.letters || [candidate.title,candidate.text,candidate.tags].join("\n")}</p>
      <button type="button" onClick={()=>{
        const keys = Object.keys(candidate) as (keyof Suggestion)[];
        if (keys.some(k=>draft[k] && candidate[k]!==draft[k]) && !window.confirm("작성 중인 같은 항목을 추천 내용으로 바꿀까요? 저장 전에는 기존 메모가 유지돼요.")) return;
        setDraft({...draft,...candidate}); setCandidate(undefined);setNotice("메모에서 내용을 확인한 뒤 저장해 주세요.");
      }}>메모에 넣기</button>
      <button type="button" onClick={()=>setCandidate(undefined)}>제안 닫기</button>
    </div>}
    <div className="memoryFields">
      <label>추천 제목<input value={draft.title} maxLength={120} onChange={e=>{setDraft({...draft,title:e.target.value});setNotice("");}}/></label>
      {draft.title && <button type="button" onClick={()=>useTitle(draft.title)}>사진 제목 칸에 넣기</button>}
      <label>사진 설명<textarea value={draft.text} maxLength={500} onChange={e=>{setDraft({...draft,text:e.target.value});setNotice("");}}/></label>
      <label>검색 태그<input value={draft.tags} maxLength={180} onChange={e=>{setDraft({...draft,tags:e.target.value});setNotice("");}}/></label>
      <label>사진 속 글자<textarea value={draft.letters} maxLength={1200} onChange={e=>{setDraft({...draft,letters:e.target.value});setNotice("");}}/></label>
    </div>
    <button type="button" className="memoryAction" disabled={!ready || !!running || ![draft.title,draft.text,draft.tags,draft.letters].some(s=>s.trim())}
      onClick={()=>{if(savePhoto(draft)) {setNotice("사진 메모를 저장했어요.");setCandidate(undefined);}}}>사진 메모 저장</button>
    <button type="button" onClick={()=>{cancel("");setDraft(saved ?? blank(item));setCandidate(undefined);}}>변경 취소</button>
    {saved && <button type="button" onClick={()=>{
      if(window.confirm("저장한 사진 메모만 지울까요? 사진과 사진 제목은 그대로 남아요.") && savePhoto(saved,true)){
        cancel("사진 메모를 삭제했어요.");setDraft(blank(item));setCandidate(undefined);
      }
    }}>메모 삭제</button>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
