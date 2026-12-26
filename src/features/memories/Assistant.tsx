import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { MediaItem, SavedAlbum } from "../../types/media";
import type { DiaryEntry } from "../diary/diaryModel";
import { categories, emptyBook, enabledKey, maxMemories, maxPhotos, parseBook, reconcile, sameMemory, storageKey,
  type Memory, type Notebook, type PhotoNote, type Source } from "./records";
import { characterDefinitions, characterName, type OwnedCharacter } from "../characters/models";
import { setAnalysisEnabled } from "../ai/runtime";
import { releaseOwnAi } from "../characters/ownAi/client";
import "./assistant.css";

type Catalog = {
  friends: OwnedCharacter[];
  items: Map<string,MediaItem>; albums: SavedAlbum[]; diaries: DiaryEntry[]; ready: boolean;
  onDisable: () => void; openSource: (source: Source) => void; openPhoto: (item: MediaItem) => void;
};
function readNotebook() {
  try { return { book: parseBook(localStorage.getItem(storageKey)), invalid:false }; }
  catch { return { book:emptyBook, invalid:true }; }
}
function useNotebook(catalog: Catalog) {
  const [enabled,setEnabled] = useState(() => {
    try { return localStorage.getItem(enabledKey) !== "off"; } catch { return false; }
  });
  const [{book,invalid},setBook] = useState(readNotebook);
  const [error,setError] = useState("");
  const {items,albums,diaries,ready} = catalog;
  const current = useMemo(() => ready ? reconcile(book,items,albums,diaries) : emptyBook, [ready,book,items,albums,diaries]);
  function write(next: Notebook, clear = false) {
    if (invalid && !clear) return false;
    if (!ready && !clear) { setError("원본 기록을 모두 불러온 다음 다시 시도해 주세요."); return false; }
    if (next.photos.length > maxPhotos || next.memories.length > maxMemories) {
      setError(`기억은 ${maxMemories}개, 사진 메모는 ${maxPhotos}개까지 보관해요. 설정에서 먼저 정리해 주세요.`);
      return false;
    }
    try {
      if (clear) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(next));
      setBook({book:next,invalid:false});
      setError("");
      return true;
    } catch { setError("변경 사항을 저장하지 못했어요. 저장 공간을 확인해 주세요."); return false; }
  }
  useEffect(() => {
    if (ready && current !== book) write(current);
  },[current,ready,book]);
  useEffect(() => { setAnalysisEnabled(enabled); if (!enabled) releaseOwnAi(); },[enabled]);
  const visible = enabled ? current : emptyBook;
  const approved = useMemo(() => new Map(visible.photos.map(p => [p.id,p])),[visible.photos]);
  return {
    ...catalog, enabled, book:visible, approved, managed:current,
    error: invalid ? "기억 목록을 읽을 수 없어요. 기존 내용은 덮어쓰지 않았어요." : error,
    toggle(value: boolean) {
      if (!value) catalog.onDisable();
      setEnabled(value);
      try { localStorage.setItem(enabledKey,value ? "on" : "off"); setError(""); }
      catch { setError("이번 실행에만 설정이 적용됐어요. 저장 공간을 확인해 주세요."); }
    },
    clear: () => write(emptyBook,true),
    remember(m: Memory, remove = false) {
      const rest = current.memories.filter(e => !sameMemory(e,m));
      return write({...current, memories:remove ? rest : [m,...rest]});
    },
    savePhoto(note: PhotoNote, remove = false) {
      const rest = current.photos.filter(e => e.id !== note.id);
      return write({...current,photos:remove ? rest : [note,...rest]});
    },
  };
}

const Context = createContext<ReturnType<typeof useNotebook> | null>(null);
export function AssistantProvider({ children, ...catalog }: Catalog & {children: ReactNode}) {
  const value = useNotebook(catalog);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useAssistant() {
  const assistant = useContext(Context);
  if (!assistant) throw new Error("AssistantProvider missing");
  return assistant;
}

export function MemoryEditor({ value, onChange }: {value: Memory; onChange:(next: Memory)=>void}) {
  return <div className="memoryFields">
    <select aria-label="기억 종류" value={value.category} onChange={e => onChange({...value,category:e.target.value as Memory["category"]})}>
      {categories.map(c => <option key={c}>{c}</option>)}
    </select>
    <input aria-label="친구에게 알려줄 한마디" maxLength={180} placeholder="기억할 한마디 (선택)" value={value.note} onChange={e=>onChange({...value,note:e.target.value})} />
  </div>;
}

function MemoryRow({memory, source}: {memory:Memory; source:Source}) {
  const {openSource,remember,friends} = useAssistant();
  const [edit,setEdit] = useState<Memory>();
  const definition = characterDefinitions.find(d=>d.id === memory.character);
  const who = definition ? characterName(definition,friends.find(f=>f.id===memory.character)) : "친구";
  return <article>
    <button onClick={()=>openSource(source)}>{source.kind === "album" ? "앨범 · "+source.album.title : "일기 · "+source.diary.title}</button>
    <p>{who} · {memory.count}번 소개 · {memory.category}</p>
    {edit ? <>
      <MemoryEditor value={edit} onChange={setEdit}/>
      <button onClick={()=>{if(remember(edit))setEdit(undefined);}}>수정 저장</button>
      <button onClick={()=>setEdit(undefined)}>취소</button>
    </> : <>
      {memory.note && <p>{memory.note}</p>}
      <button onClick={()=>setEdit(memory)}>기억 수정</button>
      <button onClick={()=>{if(window.confirm("친구의 기억만 지울까요? 원본 기록은 남아요."))remember(memory,true);}}>기억 삭제</button>
    </>}
  </article>;
}

export function AssistantSettings() {
  const a = useAssistant();
  const [limit,setLimit] = useState(20);
  return <section className="memorySettings" aria-label="AI와 추억 관리">
    <label className="assistantToggle"><input type="checkbox" checked={a.enabled} onChange={e=>a.toggle(e.target.checked)} />AI 기능 사용</label>
    <p>이 기기에서만 작동해요. 끄면 친구의 대사 생성, 사진 분석과 기록 추천이 멈춰요. 저장한 메모는 직접 지울 수 있어요.</p>
    {a.error && <p role="alert">{a.error}</p>}
    <details><summary>친구의 기억 {a.managed.memories.length}개</summary>
      <p>소개할 때 기억하기를 선택한 기록만 남아요. 원본이 삭제되면 연결도 지워져요.</p>
      {a.managed.memories.map(m=>{
        const album = m.kind === "album" && a.albums.find(e=>e.id === m.id);
        const diary = m.kind === "diary" && a.diaries.find(e=>String(e.id) === m.id);
        const source: Source | null = album ? {kind:"album",album} : diary ? {kind:"diary",diary} : null;
        return source && <MemoryRow key={JSON.stringify([m.character,m.kind,m.id])} memory={m} source={source}/>;
      })}
    </details>
    <details><summary>사진 메모 {a.managed.photos.length}개</summary>
      {a.managed.photos.slice(0,limit).map(n=>{
        const item = a.items.get(n.id);
        return item && <article key={n.id}>
          <button onClick={()=>a.openPhoto(item)}>{item.title || item.fileName}</button>
          <p>{[n.title,n.text,n.tags,n.letters].filter(Boolean).join(" · ")}</p>
          <button onClick={()=>{if(window.confirm("이 사진의 메모만 삭제할까요?"))a.savePhoto(n,true);}}>메모 삭제</button>
        </article>;
      })}
      {limit < a.managed.photos.length && <button onClick={()=>setLimit(limit+20)}>더 보기</button>}
    </details>
    {(a.error || a.managed.photos.length+a.managed.memories.length > 0) && <button onClick={()=>{
      if(window.confirm("친구에게 소개한 기억과 사진 메모를 모두 삭제할까요? 앨범, 일기와 사진 원본은 유지돼요."))a.clear();
    }}>소개한 기억과 사진 메모 모두 삭제</button>}
  </section>;
}
