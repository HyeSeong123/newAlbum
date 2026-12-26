import { DiaryIdeas } from "../memories/WritingIdeas";
import { Introduce } from "../albums/AlbumIntroductionDialog";
import { EntitySelectionBar } from '../entities/EntitySelectionBar';
import { useBackAction } from '../../hooks/useBackAction';
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bookmark, CalendarDays, CheckSquare, ChevronLeft, ChevronRight, Cloud, CloudRain, CloudSnow, MoreHorizontal, Pencil, Plus, Search, Sun, Trash2, Wind, X } from "lucide-react";
import { localDateKey } from "../calendar/calendarModel";
import { ActionMenu } from "../../components/ActionMenu";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import type { SavedAlbum } from "../../types/media";
import { chooseDiaryPhotos, isTauriRuntime } from "../../services/tauriMediaService";
import { readDiaryPhotoFiles } from "./browserDiaryStorage";
import { appendDiaryPhotos, diaryDateLabel, DIARY_MOODS, DIARY_PHOTO_ACCEPT, MAX_DIARY_PHOTOS, type DiaryEntry, type DiaryPhoto as Photo } from "./diaryModel";
import { DiaryPhoto } from "./DiaryPhoto";
import { DiaryMoodIcon } from "./DiaryMoodIcon";
import "@fontsource/noto-serif-kr/400.css";
import "@fontsource/noto-serif-kr/500.css";
import "@fontsource/noto-serif-kr/korean-400.css";
import "@fontsource/noto-serif-kr/korean-500.css";
import "./diary.css";
export { useDiary } from "./useDiary";
export type { DiaryEntry } from "./diaryModel";

const weathers = ["맑음", "흐림", "비", "눈", "바람"];
const weatherIcons = { 맑음: Sun, 흐림: Cloud, 비: CloudRain, 눈: CloudSnow, 바람: Wind };
function Weather({ value }: { value: string }) { const Icon = weatherIcons[value as keyof typeof weatherIcons] ?? Sun; return <Icon size={17} aria-hidden="true" />; }

function blankDiary(albumId: number | null = null): DiaryEntry {
  return { id: 0, date: localDateKey(new Date()), title: "", body: "", mood: "평온", weather: "맑음", album_id: albumId, photos: [] };
}

export function DiaryView({ entries, readId, albums, initialAlbumId, query = "", onQueryChange, onSave, onAssign, onDelete, onPhotosImported, error }: {
  readId?: number; entries: DiaryEntry[]; albums: SavedAlbum[]; initialAlbumId?: number; query?: string; onQueryChange: (query: string) => void;
  onSave: (entry: DiaryEntry) => Promise<void>; onAssign: (ids: number[], albumId: number | null) => Promise<void>;
  onDelete: (id: number) => Promise<void>; onPhotosImported?: () => Promise<void>; error: string;
}) {
  const [draft, setDraft] = useState<DiaryEntry | null>(() => initialAlbumId ? blankDiary(initialAlbumId) : null);
  const [readingId, setReadingId] = useState<number | null>(readId ?? null);
  const reading = entries.find(entry => entry.id === readingId);
  const original = useRef(draft ? JSON.stringify(draft) : "");
  const [month, setMonth] = useState("");
  const monthTouched = useRef(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [destination, setDestination] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const saving = useRef(false);
  const importing = useRef(false);
  const [message, setMessage] = useState("");
  const [draftError, setDraftError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const photos = draft?.photos ?? [];
  useBackAction(selecting, () => { if (!saving.current && !importing.current) { setSelecting(false); setSelected([]); } });

  useEffect(() => {
    if (!monthTouched.current && !month && entries.length) {
      setMonth(entries.reduce((latest, entry) => entry.date.slice(0, 7) > latest ? entry.date.slice(0, 7) : latest, ""));
    }
  }, [entries, month]);

  function updateDraft(patch: Partial<DiaryEntry>) { setDraft(current => current ? { ...current, ...patch } : current); }
  function read(entry: DiaryEntry) { setMessage(""); setReadingId(entry.id); }
  function open(entry: DiaryEntry) {
    if (!entry.id) setReadingId(null);
    setMessage("");
    const next = { ...entry, photos: [...(entry.photos ?? [])] };
    original.current = JSON.stringify(next); setDraftError(""); setDraft(next);
  }
  function close() {
    if (saving.current || importing.current) return;
    if (draft && JSON.stringify(draft) !== original.current && !window.confirm("저장하지 않은 내용이 있어요. 작성을 닫을까요?")) return;
    setDraft(null); setDraftError("");
  }
  useModalBehavior(close, { enabled: Boolean(draft) });
  const onDialogKeyDown = useDialogFocus(form, Boolean(draft), window.matchMedia("(max-width: 999px)").matches ? undefined : ".diaryTitleInput");

  async function run(action: () => Promise<void>, success: string) {
    if (saving.current || importing.current) return;
    saving.current = true; setBusy(true); setMessage(""); setDraftError("");
    try { await action(); setMessage(success); }
    catch (failure) {
      const text = failure instanceof Error ? failure.message : typeof failure === "string" ? failure : "저장하지 못했습니다. 다시 시도해 주세요.";
      if (draft) setDraftError(`${text} 입력한 내용은 그대로 남아 있어요.`); else setMessage(text);
    } finally { saving.current = false; setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault(); if (!draft) return;
    void run(async () => { await onSave(draft); setMonth(draft.date.slice(0, 7)); setDraft(null); }, "일기를 저장했습니다.");
  }
  function move(ids: number[], target: string) {
    void run(async () => { await onAssign(ids, target ? Number(target) : null); setSelected([]); }, "앨범 연결을 저장했습니다.");
  }
  function remove(entry: DiaryEntry) {
    if (window.confirm("이 일기를 삭제할까요? 원본 사진은 그대로 남습니다."))
      void run(async () => { await onDelete(entry.id); if (draft?.id === entry.id) setDraft(null); if (readingId === entry.id) setReadingId(null); }, "일기를 삭제했습니다.");
  }
  async function attach(read: () => Promise<Photo[]>) {
    if (!draft || saving.current || importing.current) return;
    importing.current = true; setAdding(true); setDraftError("");
    try {
      const incoming = await read();
      const next = appendDiaryPhotos(photos, incoming);
      setDraft(current => current ? { ...current, photos: next } : current);
      if (incoming.length && onPhotosImported) {
        try { await onPhotosImported(); } catch { /* The attachment itself has already been imported successfully. */ }
      }
    } catch (failure) { setDraftError(failure instanceof Error ? failure.message : typeof failure === "string" ? failure : "사진을 가져오지 못했습니다. 다시 선택해 주세요."); }
    finally { importing.current = false; setAdding(false); }
  }
  function addPhotos() {
    if (photos.length >= MAX_DIARY_PHOTOS || busy || adding) return;
    if (isTauriRuntime()) void attach(() => chooseDiaryPhotos(MAX_DIARY_PHOTOS - photos.length));
    else fileInput.current?.click();
  }
  function changeMonth(delta: number) {
    const base = new Date(`${month || localDateKey(new Date()).slice(0, 7)}-01T12:00:00`);
    base.setMonth(base.getMonth() + delta); monthTouched.current = true; setMonth(localDateKey(base).slice(0, 7)); setSelected([]);
  }
  function changeQuery(value: string) {
    setSelected([]);
    onQueryChange(value);
  }
  const visible = useMemo(() => entries.filter(entry => {
    if (query.trim()) return `${entry.title} ${entry.body}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    return !month || entry.date.startsWith(month);
  }).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id), [entries, month, query]);
  const monthTitle = month ? `${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월` : "모든 날의 기록";

  return <div className="diaryView">
    <header className="diaryHeading">
      <div className="diaryHeadingCopy"><span className="diaryEyebrow">곰고미 · 하루의 기록</span><h1>나의 일기장</h1></div>
      <div className="diaryHeadingActions">
        <button className="diaryPrimary" onClick={() => open(blankDiary())} disabled={!!error}><Pencil size={16} />일기 쓰기</button>
      </div>
    </header>
    <label className="diarySearch"><Search size={17} /><input aria-label="일기 검색" placeholder="일기 검색" value={query} onChange={e => changeQuery(e.target.value)} />{query && <button type="button" aria-label="검색 지우기" onClick={() => changeQuery("")}><X size={15} /></button>}</label>
    <div className="diaryListTools">
      <div className="diaryMonthNav"><button aria-label="이전 달" onClick={() => changeMonth(-1)} disabled={!!query}><ChevronLeft size={18} /></button><label><span>{query ? "찾아본 이야기" : monthTitle}</span><input type="month" aria-label="일기 월 선택" value={month} onInput={e => { monthTouched.current = true; setMonth(e.currentTarget.value); setSelected([]); }} disabled={!!query} /></label><button aria-label="다음 달" onClick={() => changeMonth(1)} disabled={!!query}><ChevronRight size={18} /></button>{month && <button className="diaryAllMonths" onClick={() => { monthTouched.current = true; setMonth(""); setSelected([]); }}>전체 일기</button>}</div>
      <div className="diaryListCount"><span>{visible.length}편의 기록</span>{!!entries.length && <button aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setSelected([]); }}><CheckSquare size={15} />{selecting ? "선택 취소" : "선택"}</button>}</div>
    </div>
    {error && <p className="diaryNotice" role="alert">{error}</p>}{message && <p className="diaryNotice" role="status">{message}</p>}
    {selecting && <EntitySelectionBar className="diaryBulk" count={selected.length} unit="일기" counter="편" hint={false} busy={busy} allLabel="현재 결과 전체 선택" onAll={()=>setSelected(visible.map(entry=>entry.id))} onClear={()=>setSelected([])} onClose={()=>{setSelecting(false);setSelected([]);}}>
      <label>연결할 앨범 <select aria-label="선택한 일기의 앨범" value={destination} onChange={e=>setDestination(e.target.value)}><option value="">앨범 연결 해제</option>{albums.map(a=><option key={a.id} value={a.id}>{a.title}</option>)}</select></label><button className="diaryPrimary" disabled={busy || !selected.length} onClick={()=>move(selected,destination)}>앨범 연결 저장</button>
    </EntitySelectionBar>}
    {!error && !visible.length && <section className="diaryEmpty" aria-label="빈 일기장">
      <Bookmark className="diaryBookmark" size={30} fill="currentColor" strokeWidth={0} aria-hidden="true" />
      <span className="diaryEmptyEyebrow">나의 일기장</span>
      <h2>{!entries.length ? "아직 펼치지 않은 첫 페이지" : query ? "찾는 이야기가 없어요" : "이번 달은 아직 빈 페이지예요"}</h2>
      <p>{!entries.length ? "오늘의 마음과 사진을 한 장씩 남겨 보세요." : query ? "다른 단어로 일기를 찾아보세요." : "오늘의 기록을 남기거나 다른 달의 일기를 펼쳐 보세요."}</p>
      <div className="diaryEmptyLines" aria-hidden="true" />
      {!entries.length && <button className="diaryPrimary" onClick={() => open(blankDiary())}><Pencil size={16} />첫 일기 쓰기</button>}
    </section>}
    <div className="diaryCards">{visible.map(entry => <article key={entry.id} className={`diaryCard${selected.includes(entry.id) ? " isSelected" : ""}`}>
      <Bookmark className="diaryBookmark" size={28} fill="currentColor" strokeWidth={0} aria-hidden="true" />
      <div className="diaryCardMenu">{selecting ? <label className="diarySelect"><input type="checkbox" checked={selected.includes(entry.id)} onChange={e => setSelected(current => e.target.checked ? [...current, entry.id] : current.filter(id => id !== entry.id))} aria-label={`${entry.title} 선택`} /><span>선택</span></label> : <ActionMenu label={`${entry.title} 일기 메뉴`} icon={<MoreHorizontal size={19} />} disabled={busy} actions={[{ label: "일기 수정", icon: <Pencil size={16} />, onSelect: () => open(entry) }, { label: "일기 삭제", icon: <Trash2 size={16} />, danger: true, onSelect: () => remove(entry) }]} />}</div>
      <button className="diaryOpen" disabled={busy || adding} onClick={() => selecting ? setSelected(current => current.includes(entry.id) ? current.filter(id => id !== entry.id) : [...current, entry.id]) : read(entry)} aria-pressed={selecting ? selected.includes(entry.id) : undefined}>
        <time dateTime={entry.date}>{diaryDateLabel(entry.date)}</time>
        <span className="diaryAtmosphere"><Weather value={entry.weather} />{entry.weather}<span aria-hidden="true">·</span><DiaryMoodIcon value={entry.mood} />{entry.mood}</span>
        <h3>{entry.title}</h3><p className={(entry.photos?.length ?? 0) ? "" : "diaryLongExcerpt"}>{entry.body || "그날의 이야기를 이어 적어 보세요."}</p>
        {!!entry.photos?.length && <span className="diaryPhotoPrints">{entry.photos.slice(0, 2).map(photo => <span className="diaryPhotoPrint" key={photo.id}><DiaryPhoto photo={photo} /></span>)}</span>}
        <span className="diaryCardFoot">{entry.photos?.length ? `사진 ${entry.photos.length}장` : ""}<span>{albums.find(a => Number(a.id) === entry.album_id)?.title ?? "내 일기장"}</span></span>
      </button>
    </article>)}</div>
    {reading && !draft && <DiaryReadDialog entry={reading} notice={message} albumTitle={albums.find(album => Number(album.id) === reading.album_id)?.title} onClose={() => setReadingId(null)} onEdit={() => open(reading)} />}
    {draft && <div className="modalBackdrop diaryBackdrop"><section className="diaryDialog" role="dialog" aria-modal="true" aria-label={draft.id ? "일기 수정" : "새 일기"}>
      <Bookmark className="diaryBookmark" size={30} fill="currentColor" strokeWidth={0} aria-hidden="true" />
      <form ref={form} tabIndex={-1} onSubmit={submit} onKeyDown={onDialogKeyDown}><fieldset disabled={busy || adding}>
        <div className="diaryDialogTop"><span>{draft.id ? "일기 수정" : "오늘의 기록"}</span><button className="diaryIconButton" type="button" aria-label="닫기" onClick={close}><X size={21} /></button></div>
        <div className="diaryMetadata"><label className="diaryDateInput"><CalendarDays size={18} /><span>{diaryDateLabel(draft.date, true)}</span><input aria-label="날짜" type="date" required value={draft.date} onInput={e => updateDraft({ date: e.currentTarget.value })} /></label><div className="diaryMoodWeather"><label><Weather value={draft.weather} /><select aria-label="날씨" value={draft.weather} onChange={e => updateDraft({ weather: e.target.value })}>{weathers.map(w => <option key={w}>{w}</option>)}</select></label><label><DiaryMoodIcon value={draft.mood} /><select aria-label="오늘의 기분" value={draft.mood} onChange={e => updateDraft({ mood: e.target.value })}>{DIARY_MOODS.map(m => <option key={m}>{m}</option>)}</select></label></div></div>
        <div className="diaryEditorBody"><div className="diaryWriting"><input className="diaryTitleInput" aria-label="제목" required maxLength={120} placeholder="오늘을 기억할 제목" value={draft.title} onChange={e => updateDraft({ title: e.target.value })} /><textarea aria-label="내용" maxLength={20000} rows={8} placeholder="오늘은 어떤 하루였나요?" value={draft.body} onChange={e => updateDraft({ body: e.target.value })} /></div>
        <div className="diaryEditorSide"><div className="diaryAttachments"><div className="diaryAttachmentHeading"><span>오늘의 사진 <strong aria-live="polite">{photos.length} / {MAX_DIARY_PHOTOS}</strong></span><button type="button" disabled={photos.length >= MAX_DIARY_PHOTOS || busy || adding} onClick={addPhotos}><Plus size={15} />사진 추가</button></div>
          <input ref={fileInput} type="file" accept={DIARY_PHOTO_ACCEPT} multiple hidden aria-label="일기 사진 파일" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void attach(() => readDiaryPhotoFiles(files, MAX_DIARY_PHOTOS - photos.length)); }} />
          <div className="diaryAttachmentList">{photos.map((photo, index) => <div className="diaryAttachmentPrint" key={photo.id}><DiaryPhoto photo={photo} /><button type="button" className="diaryRemovePhoto" aria-label={`${index + 1}번째 사진 첨부 해제`} onClick={() => updateDraft({ photos: photos.filter(p => p.id !== photo.id) })}><X size={14} /></button></div>)}{photos.length < MAX_DIARY_PHOTOS && <button type="button" className="diaryAddPhoto" onClick={addPhotos} aria-label="일기 사진 추가"><Plus size={22} /><span>{adding ? "사진을 가져오는 중" : "사진 추가"}</span></button>}</div>
          <p className="diaryPhotoHint" aria-live="polite">{adding ? "사진을 가져오고 있어요." : photos.length === MAX_DIARY_PHOTOS ? "사진 6장을 모두 담았어요. 바꾸려면 사진을 먼저 빼 주세요." : "사진은 최대 6장까지 첨부할 수 있어요."}</p>
        </div>
        <DiaryIdeas draft={draft} />
        <label className="diaryAlbumChoice">담을 앨범<select aria-label="앨범" value={draft.album_id ?? ""} onChange={e => updateDraft({ album_id: e.target.value ? Number(e.target.value) : null })}><option value="">내 일기장</option>{albums.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}</select></label>
        {draftError && <p className="diaryNotice diaryError" role="alert">{draftError}</p>}
        </div></div>
        <div className="diaryDialogActions">{draft.id > 0 && <button className="diaryDelete" type="button" onClick={() => remove(draft)}><Trash2 size={15} />일기 삭제</button>}<button className="diaryCancel" type="button" onClick={close}>취소</button><button className="diaryPrimary" type="submit" disabled={busy || adding}>{busy ? "저장 중" : "일기 저장"}</button></div>
      </fieldset></form></section></div>}
  </div>;
}

function DiaryReadDialog({ entry, albumTitle, notice, onClose, onEdit }: {
  entry: DiaryEntry; albumTitle?: string; notice: string; onClose: () => void; onEdit: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const onKeyDown = useDialogFocus(panel);
  useModalBehavior(onClose);
  return <div className="modalBackdrop diaryBackdrop">
    <section ref={panel} tabIndex={-1} onKeyDown={onKeyDown} className="diaryDialog diaryReadDialog" role="dialog" aria-modal="true" aria-label="일기 상세">
      <Bookmark className="diaryBookmark" size={30} fill="currentColor" strokeWidth={0} aria-hidden="true" />
      <header className="diaryDialogTop"><span>그날의 기록</span><button className="diaryIconButton" type="button" aria-label="닫기" onClick={onClose}><X size={21} /></button></header>
      <article className="diaryReadContent">
        <time dateTime={entry.date}>{diaryDateLabel(entry.date, true)}</time>
        <div className="diaryAtmosphere"><Weather value={entry.weather} />{entry.weather}<span aria-hidden="true">·</span><DiaryMoodIcon value={entry.mood} />{entry.mood}</div>
        <h2>{entry.title}</h2>
        <p className="diaryReadBody">{entry.body || "아직 적어 둔 이야기가 없어요."}</p>
        {!!entry.photos?.length && <section className="diaryReadPhotos" aria-label={`첨부 사진 ${entry.photos.length}장`}>
          {entry.photos.map(photo => <div className="diaryReadPhoto" key={photo.id}><DiaryPhoto photo={photo} /></div>)}
        </section>}
        <p className="diaryReadAlbum"><Bookmark size={16} aria-hidden="true" />{albumTitle ?? "내 일기장"}</p>
        <Introduce source={{kind:"diary",diary:entry}} />
        {notice && <p className="diaryNotice" role="status">{notice}</p>}
      </article>
      <footer className="diaryDialogActions"><button className="diaryCancel" type="button" onClick={onClose}>닫기</button><button className="diaryPrimary" type="button" onClick={onEdit}><Pencil size={16} />일기 수정</button></footer>
    </section>
  </div>;
}
