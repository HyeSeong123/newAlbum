import { useBackAction } from '../../hooks/useBackAction';
import { EntitySelectionBar } from '../entities/EntitySelectionBar';
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowUpDown, BookPlus, CheckSquare, ChevronLeft, ChevronRight, ImagePlus, MapPin, Music, Play, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import type { MediaItem } from "../../types/media";
import { EmptyState, MediaVisual } from "../../components/MediaVisual";
import { useRowSelection } from "../../hooks/useRowSelection";
import { useMobileLayout } from "../../hooks/useMobileLayout";
import { loadDayNotes } from "../calendar/calendarModel";
import { groupByTakenDate } from "./mediaService";
import { arrangeJournalItems, formatJournalDate, mediaSummary } from "./journalModel";
import { selectMediaCollection, type LibrarySort, type LibraryMediaType } from "./collectionModel";
import { TakenDateFilter } from "./TakenDateFilter";
import { RegionEditor } from "../map/RegionEditor";
import "./library-search.css";

const GALLERY_PAGE_SIZE = 48;

export function Library({
  viewTabs,
  preferRecent,
  onStartAlbum,
  items,
  selected,
  onOpen,
  selectionMode,
  selectedIds,
  onToggleSelection,
  onSelectAll,
  onClearSelection,
  onToggleSelectionMode,
  selectedCount,
  commentCounts,
  onCreateAlbum,
  onDeleteSelected,
  onAssignRegion,
  onImport,
  scopeKey,
  emptyText,
  onDateSearch,
  query,
  onQueryChange,
}: {
  viewTabs: ReactNode;
  preferRecent: boolean;
  onStartAlbum: () => void;
  items: MediaItem[];
  selected: MediaItem | null;
  onOpen: (item: MediaItem, collection?: MediaItem[]) => void;
  selectionMode: boolean;
  selectedIds: Set<string>;
  onToggleSelection: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onClearSelection: () => void;
  onToggleSelectionMode: () => void;
  selectedCount: number;
  commentCounts: Record<string, number>;
  onCreateAlbum: () => void;
  onDeleteSelected: () => void;
  onAssignRegion: (ids: string[], code: string, district?: string, country?: string, city?: string) => Promise<void>;
  onImport?: () => void;
  scopeKey: string;
  emptyText: string;
  onDateSearch: () => void;
  query: string;
  onQueryChange: (value: string) => void;
}) {
  useBackAction(selectionMode, () => { setBulkRegionOpen(false); onToggleSelectionMode(); });
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<LibrarySort>(preferRecent ? "registered-desc" : "date-desc");
  const mobile = useMobileLayout();
  useEffect(() => { if (mobile && sort === 'views') setSort('date-desc'); }, [mobile, sort]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [bulkRegionOpen, setBulkRegionOpen] = useState(false);
  const [mediaType, setMediaType] = useState<LibraryMediaType>("all");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [commentsOnly, setCommentsOnly] = useState(false);
  const [minimumRating, setMinimumRating] = useState(0);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [expandedDates, setExpandedDates] = useState<Set<string>>(() => new Set());
  const [dayNotes] = useState(loadDayNotes);
  const activeCommentsOnly = !mobile && commentsOnly;
  const dragSelection = useRowSelection(selectionMode, onToggleSelection, (id) => selectedIds.has(id));
  const visibleCollection = useMemo(() => selectMediaCollection(items, {
    mediaType, favoritesOnly, commentsOnly: activeCommentsOnly, minimumRating, sort, startDate, endDate,
  }, commentCounts), [items, mediaType, favoritesOnly, activeCommentsOnly, minimumRating, sort, startDate, endDate, commentCounts]);
  const advancedFilterCount = Number(mediaType !== "all") + Number(favoritesOnly) + Number(activeCommentsOnly) + Number(minimumRating > 0);
  const activeFilterCount = advancedFilterCount + Number(Boolean(startDate || endDate));
  const pageCount = Math.max(1, Math.ceil(visibleCollection.length / GALLERY_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const startIndex = (currentPage - 1) * GALLERY_PAGE_SIZE;
  const visibleItems = visibleCollection.slice(startIndex, startIndex + GALLERY_PAGE_SIZE);
  const dateGrouped = sort === "date-desc" || sort === "date-asc";
  const sortTitles: Record<LibrarySort, string> = { "date-desc": "촬영일 최신순", "date-asc": "촬영일 오래된순", "registered-desc": "등록일 최신순", "registered-asc": "등록일 오래된순", rating: "별점 높은순", comments: "댓글 많은순", name: "이름순", views: "조회수 많은순" };
  const displayGroups = dateGrouped ? Object.entries(groupByTakenDate(visibleItems)) : [[sortTitles[sort], visibleItems] as const];
  const rangeStart = visibleCollection.length ? startIndex + 1 : 0;
  const rangeEnd = Math.min(startIndex + GALLERY_PAGE_SIZE, visibleCollection.length);
  const locationIds = useMemo(() => selectedIds.size
    ? items.filter(item => item.fileType !== "audio" && selectedIds.has(item.id)).map(item => item.id)
    : [], [items, selectedIds]);

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount));
  }, [pageCount]);

  useEffect(() => { setPage(1); setExpandedDates(new Set()); }, [sort, mediaType, favoritesOnly, activeCommentsOnly, minimumRating, startDate, endDate, scopeKey]);

  function clearFilters() {
    setMediaType("all"); setFavoritesOnly(false); setCommentsOnly(false); setMinimumRating(0);
    setStartDate(""); setEndDate(""); setSort("date-desc");
    if (query) onQueryChange("");
  }

  const dateFilter = <TakenDateFilter startDate={startDate} endDate={endDate} onChange={(start, end) => {
    setStartDate(start); setEndDate(end); onDateSearch();
  }} />;
  const filterCount = mobile ? activeFilterCount : advancedFilterCount;
  const searchActions = <div className="librarySearchActions">
    <button className={filtersOpen || filterCount ? "iconText filterActive" : "iconText"} aria-expanded={filtersOpen} aria-controls="libraryFilters" onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={17} />필터{filterCount ? ` ${filterCount}` : ""}</button>
    <button className="iconText" aria-label="초기화" title="검색 조건 전체 초기화" disabled={!activeFilterCount && !query && sort === "date-desc"} onClick={clearFilters}><X size={16} /><span className="libraryResetLabel">초기화</span></button>
  </div>;

  return (
    <div className="libraryView">
      <div className="panelHeader collectionTools">
        {!selectionMode && viewTabs}
      </div>
      <section id="photo-panel-grid" role="tabpanel" aria-labelledby="photo-tab-grid">
      {!selectionMode && <section className="librarySearchPanel" aria-label="사진 검색 조건">
        {!mobile && <div className="librarySearchHead">
          <div><h2>검색 조건</h2>{Boolean(activeFilterCount || query.trim()) && <span>{activeFilterCount + Number(Boolean(query.trim()))}개 조건 적용 중</span>}</div>
          {searchActions}
        </div>}
        <div className="librarySearchBasics">
          <label className="searchBox libraryKeywordSearch"><Search size={18} /><input aria-label="사진과 추억 검색" value={query} onChange={event => onQueryChange(event.target.value)} placeholder="제목·파일명·설명 검색" />{query && <button className="searchClear" aria-label="검색 지우기" onClick={() => onQueryChange("")}><X size={15} /></button>}</label>
          {!mobile && dateFilter}
          <label className="sortControl"><ArrowUpDown size={17} /><select aria-label="정렬 기준" value={sort} onChange={(event) => setSort(event.target.value as LibrarySort)}>
            <option value="date-desc">촬영일 최신순</option><option value="date-asc">촬영일 오래된순</option><option value="registered-desc">등록일 최신순</option><option value="registered-asc">등록일 오래된순</option><option value="rating">별점 높은순</option>{!mobile && <option value="views">조회수 많은순</option>}<option value="name">이름순</option>
          </select></label>
          {mobile && searchActions}
        </div>
      {filtersOpen && <div id="libraryFilters">
        {mobile && dateFilter}
        <section className="filterPanel" aria-label="사진 필터">
          <label>종류<select aria-label="미디어 종류" value={mediaType} onChange={(event) => setMediaType(event.target.value as LibraryMediaType)}><option value="all">전체</option><option value="image">사진</option><option value="video">영상</option><option value="audio">음원</option></select></label>
          <label>최소 별점<select aria-label="최소 별점" value={minimumRating} onChange={(event) => setMinimumRating(Number(event.target.value))}><option value="0">전체</option>{[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>{score}점 이상</option>)}</select></label>
          <label className="filterCheck"><input type="checkbox" checked={favoritesOnly} onChange={(event) => setFavoritesOnly(event.target.checked)} />즐겨찾기만</label>
          {!mobile && <label className="filterCheck"><input type="checkbox" checked={commentsOnly} onChange={(event) => setCommentsOnly(event.target.checked)} />댓글 있는 사진만</label>}
        </section>
      </div>}
      </section>}
      <div className="libraryResultsBar"><strong aria-live="polite">검색 결과 {visibleCollection.length}개</strong>{!selectionMode && visibleCollection.length > 0 && <button className="startAlbumAction" onClick={onStartAlbum}><BookPlus size={17} />앨범 만들기</button>}<button className={selectionMode ? "selectionToggle activeAction" : "selectionToggle"} aria-pressed={selectionMode} onClick={() => { setBulkRegionOpen(false); onToggleSelectionMode(); }}><CheckSquare size={17} />{selectionMode ? "선택 취소" : "선택"}</button></div>
      {selectionMode && (
        <EntitySelectionBar className="selectionDock" count={selectedCount} unit="항목" allLabel={`현재 결과 전체 선택 (${visibleCollection.length}개)`} onAll={() => onSelectAll(visibleCollection.map(item => item.id))} onClear={onClearSelection} onClose={onToggleSelectionMode}>
            <button className="iconText" onClick={onCreateAlbum} disabled={!selectedCount}><Plus size={17} />앨범 만들기</button>
            <button className="iconText" aria-expanded={bulkRegionOpen} aria-controls="libraryBulkRegion" onClick={() => setBulkRegionOpen(value => !value)} disabled={!locationIds.length}><MapPin size={17} />지역 일괄 수정</button>
            <button className="dangerButton" onClick={onDeleteSelected} disabled={!selectedCount}><Trash2 size={17} />삭제</button>
        </EntitySelectionBar>
      )}
      {selectionMode && bulkRegionOpen && <div id="libraryBulkRegion" className="libraryBulkRegion">
        <RegionEditor count={locationIds.length} initiallyEditing onSave={(code, district, country, city) => onAssignRegion(locationIds, code, district, country, city)} />
      </div>}
      {!items.length && (onImport
        ? <EmptyState title="아직 사진 기록이 없습니다." description="사진과 영상을 가져오면 날짜별로 정리해서 볼 수 있습니다. 원본 파일은 그대로 유지됩니다." actionLabel="사진 가져오기" actionIcon={<ImagePlus size={18} />} onAction={onImport} />
        : <EmptyState text={emptyText} />)}
      {Boolean(items.length) && !visibleCollection.length && <EmptyState text="조건에 맞는 사진과 영상이 없습니다." />}
      <div className={selectionMode ? "galleryGrid selecting" : "galleryGrid"} {...dragSelection}>
        {displayGroups.map(([date, datedItems], dayIndex) => {
          const arrangedItems = dateGrouped ? arrangeJournalItems(datedItems) : datedItems;
          const expanded = !dateGrouped || selectionMode || expandedDates.has(date);
          const displayedItems = expanded ? arrangedItems : arrangedItems.slice(0, 3);
          const note = dateGrouped ? dayNotes[date] || (!mobile ? arrangedItems.find((item) => item.comment.trim())?.comment : undefined) : undefined;
          return <section className="journalDay" key={date}>
          <header className="journalDayHeader"><h2>{dateGrouped ? formatJournalDate(date, scopeKey.startsWith("all:")) : date}</h2><span>{mediaSummary(datedItems)}</span></header>
          <div className={`journalMosaic count-${Math.min(displayedItems.length, 4)} ${(dayIndex > 0 || !dateGrouped) ? "compact" : ""}`}>{displayedItems.map((item, index) => (
          <button
            key={item.id}
            data-media-id={item.id}
            data-selection-id={item.id}
            className={[
              "mediaTile",
              index === 0 ? "featured" : "",
              (item.height ?? 0) > (item.width ?? 0) ? "portrait" : "landscape",
              selected?.id === item.id ? "selected" : "",
              selectedIds.has(item.id) ? "multiSelected" : "",
            ].filter(Boolean).join(" ")}
            onClick={() => onOpen(item, visibleCollection)}
            aria-label={`${item.fileName} ${selectionMode ? "선택" : "상세보기"}`}
            aria-pressed={selectionMode ? selectedIds.has(item.id) : undefined}
          >
            <MediaVisual item={item} className="thumb">
              {item.fileType === "video" && <span className="videoDuration"><Play size={12} fill="currentColor" />{item.duration || "영상"}</span>}
              {item.fileType === "audio" && <Music className="mediaBadge" size={24} />}
              {selectionMode && (
                <span className="selectMark" aria-label={selectedIds.has(item.id) ? "선택됨" : "선택 안 됨"}>
                </span>
              )}
            </MediaVisual>
            <small className="mediaDate">{item.takenAt ?? "날짜 없음"}</small>
          </button>
          ))}</div>
          {note && <p className="journalCaption">{note}</p>}
          {dateGrouped && arrangedItems.length > 3 && !selectionMode && <button className="journalMore" aria-expanded={expanded} onClick={() => setExpandedDates((current) => {
            const next = new Set(current);
            if (expanded) next.delete(date); else next.add(date);
            return next;
          })}>{expanded ? "접기" : `기록 ${arrangedItems.length - 3}개 더보기`}<ChevronRight size={16} /></button>}
        </section>})}
      </div>
      {visibleCollection.length > GALLERY_PAGE_SIZE && (
        <nav className="pagination" aria-label="모아보기 페이지">
          <span>{rangeStart}-{rangeEnd} / {visibleCollection.length}장</span>
          <div>
            <button onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={currentPage === 1}>
              <ChevronLeft size={17} />이전
            </button>
            <strong>{currentPage} / {pageCount}</strong>
            <button onClick={() => setPage((current) => Math.min(pageCount, current + 1))} disabled={currentPage === pageCount}>
              다음<ChevronRight size={17} />
            </button>
          </div>
        </nav>
      )}
      </section>
    </div>
  );
}

