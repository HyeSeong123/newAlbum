import { useContext, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HeartHandshake } from "lucide-react";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { HelpCharacterContext } from "../characters/CharacterHelp";
import { characterDefinitions, characterName } from "../characters/models";
import { CharacterVisual } from "../characters/CharacterVisual";
import { introductionNote, type Source } from "../memories/records";
import { respond, storyText } from "../memories/story";
import { MemoryEditor, useAssistant } from "../memories/Assistant";

export function Introduce({source}: {source: Source}) {
  const {enabled} = useAssistant();
  const friend = useContext(HelpCharacterContext);
  const definition = characterDefinitions.find(d=>d.id === friend?.id);
  const name = definition ? characterName(definition,friend) : "";
  const [open,setOpen] = useState(false);
  if (!enabled) return null;
  return <>
    <button type="button" className="albumIntroduceAction" aria-haspopup="dialog" onClick={event=>{
      event.currentTarget.focus({preventScroll:true}); setOpen(true);
    }}><HeartHandshake size={18} aria-hidden="true" /><span>{name || "대표 친구"}에게 소개하기</span></button>
    {open && createPortal(<IntroductionDialog key={friend?.id} source={source} name={name} onClose={()=>setOpen(false)} />,document.body)}
  </>;
}

function IntroductionDialog({source,name,onClose}: {source: Source; name:string; onClose:()=>void}) {
  const {approved,book,remember,error,ready} = useAssistant();
  const friend = useContext(HelpCharacterContext);
  const definition = characterDefinitions.find(d=>d.id === friend?.id);
  const album = source.kind === "album";
  const label = album ? "앨범" : "일기";
  const [includeNotes,setIncludeNotes] = useState(false);
  const hasNotes = album && source.album.items.some(item=>approved.has(item.id));
  const content = useMemo(()=>storyText(source,includeNotes ? approved : undefined),[source,includeNotes,approved]);
  const [memory,setMemory] = useState(()=>introductionNote(book,source,friend?.id ?? ""));
  const [save,setSave] = useState(false);
  const [reply,setReply] = useState("");
  const [limit,setLimit] = useState(60);
  const [turn,setTurn] = useState(0);
  const panel = useRef<HTMLElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const focus = useDialogFocus(panel,true,".albumIntroClose");
  useModalBehavior(onClose);
  function share() {
    if (!friend || !definition || !content.hasStory) return;
    const line = respond(content.sections,friend.id,friend.affection,memory.count-1,turn);
    if (!line || (!turn && save && !remember(memory))) return;
    setReply(line);
    setTurn(turn+1);
    requestAnimationFrame(()=>result.current?.focus());
  }
  return <div className="albumIntroBackdrop" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section ref={panel} tabIndex={-1} onKeyDown={focus} className="albumIntroDialog" role="dialog" aria-modal="true" aria-labelledby="albumIntroTitle">
      <header className="albumIntroHeader">
        <h2 id="albumIntroTitle">{name ? name+"에게 "+label+" 소개하기" : label+" 소개 준비"}</h2>
        <button type="button" className="albumIntroClose" onClick={onClose}>닫기</button>
      </header>
      {reply && friend && definition ? <>
        <div className="memoryReply" role="status" tabIndex={-1} ref={result}>
          <div><CharacterVisual definition={definition} stage={friend.growthStage} affection={friend.affection} expression="idle" /></div>
          <p>{reply}</p>
        </div>
        {save && <p>친구의 기억에 이 {label}을 연결했어요.</p>}
        {content.sections.length>1 && turn<Math.min(4,content.sections.length) &&
          <button type="button" className="memoryAction" onClick={share}>다른 대목 함께 읽기</button>}
      </> : <>
        <p>이 기기에서 아래 글만 함께 읽어요.{album && " 연결된 일기는 제외해요."}</p>
        <div className="albumIntroPreview" role="region" aria-label={"소개할 "+label+" 내용"} tabIndex={0}>
          {content.dates && <small>{content.dates}</small>}
          {content.sections.slice(0,limit).map((s,i)=><p key={i}>{s}</p>)}
          {content.sections.length>limit && <button type="button" onClick={()=>setLimit(limit+60)}>나머지 글 더 보기</button>}
          {!content.hasStory && <p>{album ? "사진 설명이나 챕터, 편지를 작성한 뒤 소개해 주세요." : "일기 내용을 적은 뒤 소개해 주세요."}</p>}
        </div>
        {!name ? <p>대표 친구를 선택한 뒤 소개할 수 있어요.</p> : <div className="memoryChoices">
          {hasNotes && <label><input type="checkbox" checked={includeNotes} onChange={e=>setIncludeNotes(e.target.checked)} />저장한 사진 메모와 글자도 포함</label>}
          {memory.count>1 && <small>전에 {memory.count-1}번 소개했어요. {memory.note}</small>}
          <label><input type="checkbox" checked={save} onChange={e=>setSave(e.target.checked)} />친구의 기억에 남기기</label>
          {save && <MemoryEditor value={memory} onChange={setMemory}/>}
          {save && error && <p role="alert">{error}</p>}
          <button type="button" className="memoryAction" disabled={!content.hasStory || !ready} onClick={share}>소개하기</button>
        </div>}
      </>}
    </section>
  </div>;
}
