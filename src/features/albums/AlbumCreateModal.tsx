import { useRef, useState, type FormEvent } from "react";
import { Check, LoaderCircle, X } from "lucide-react";
import type { MediaItem } from "../../types/media";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { useModalBehavior } from "../../hooks/useModalBehavior";
import { AlbumIdeas } from "../memories/WritingIdeas";
import { AlbumColorPicker, DEFAULT_ALBUM_COLOR } from "./AlbumCover";
import { CalendarRegistrationFields } from "../calendar/CalendarRegistrationFields";
import { calendarRegistrationError, type CalendarRegistrationOptions } from "../calendar/calendarModel";

export function AlbumCreateModal({ items: selected, initialTitle = "", onClose, onCreate }: { items: MediaItem[]; initialTitle?: string; onClose: () => void; onCreate: (title: string, color: string, calendar: CalendarRegistrationOptions | undefined, items: MediaItem[]) => Promise<void> }) {
  const panel = useRef<HTMLElement>(null);
  const onKeyDown = useDialogFocus(panel, true, ".albumTitleField input");
  const [extra,setExtra] = useState<MediaItem[]>([]);
  const items = extra.length ? [...selected,...extra] : selected;
  const [title, setTitle] = useState(initialTitle);
  const [color, setColor] = useState(DEFAULT_ALBUM_COLOR);
  const [calendar, setCalendar] = useState<CalendarRegistrationOptions>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useModalBehavior(() => { if (!busy) onClose(); });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim() || (calendar && calendarRegistrationError(calendar, items))) return;
    setBusy(true); setError("");
    try { await onCreate(title.trim(), color, calendar, items); onClose(); }
    catch { setError("앨범을 만들지 못했습니다. 입력한 이름은 화면에 남아 있습니다. 다시 만들기를 눌러 주세요."); }
    finally { setBusy(false); }
  }
  return <div className="modalBackdrop">
    <section ref={panel} tabIndex={-1} onKeyDown={onKeyDown} className="albumCreateModal" role="dialog" aria-modal="true" aria-labelledby="albumCreateTitle">
      <div className="detailHeader"><strong id="albumCreateTitle">앨범 만들기</strong><button title="닫기" className="closeButton" disabled={busy} onClick={onClose}><X size={18} /></button></div>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy}>
          <label className="albumTitleField">제목<input required maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <p>{items.length}개의 기록을 앨범에 담습니다.</p>
          <AlbumIdeas items={selected} extra={extra}
            onToggle={item=>setExtra(list=>list.some(i=>i.id===item.id) ? list.filter(i=>i.id!==item.id) : [...list,item])}
            onTitle={suggestion=>{if(!title.trim() || window.confirm("작성 중인 앨범 제목을 변경할까요?"))setTitle(suggestion);}} />
          <AlbumColorPicker value={color} onChange={setColor} items={items} title={title || "나의 추억"} />
          <CalendarRegistrationFields value={calendar} onChange={setCalendar} title={title} items={items} />
          {error && <p role="alert">{error}</p>}
          <div className="albumActions albumCreateFooter" data-help-dock><button type="button" onClick={onClose}>취소</button><button type="submit" className="primaryControl" disabled={!title.trim() || !items.length || Boolean(calendar && calendarRegistrationError(calendar, items))}>{busy ? <LoaderCircle className="spinIcon" size={17} /> : <Check size={17} />}{busy ? "만드는 중" : "만들기"}</button></div>
        </fieldset>
      </form>
    </section>
  </div>;
}
