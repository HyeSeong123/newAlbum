import type { MediaItem, SavedAlbum } from "../../types/media";

/** Album membership keeps its saved order; media details come from the current library. */
export function syncAlbumMedia(albums: SavedAlbum[], items: MediaItem[], mediaLoaded = true): SavedAlbum[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  let changed = false;
  const synced = albums.map((album) => {
    let next: MediaItem[] | undefined;
    album.items.forEach((item, index) => {
      const current = byId.get(item.id) ?? (mediaLoaded ? undefined : item);
      if (current !== item && !next) next = album.items.slice(0, index);
      if (next && current) next.push(current);
    });
    if (!next) return album;
    changed = true;
    return { ...album, items: next };
  });
  return changed ? synced : albums;
}

export function journalMonths(items: MediaItem[]): string[] {
  return [...new Set(items.flatMap((item) => item.takenAt ? [item.takenAt.slice(0, 7)] : []))].sort().reverse();
}

export function resolveJournalMonth(requested: string | null, items: MediaItem[]): string {
  const months = journalMonths(items);
  if (requested === "all" || requested === "favorites" || requested === "undated" || (requested && months.includes(requested))) return requested;
  return months[0] ?? (items.length ? "undated" : "all");
}

export function filterJournalMonth(items: MediaItem[], month: string): MediaItem[] {
  if (month === "all") return items;
  if (month === "favorites") return items.filter((item) => item.favorite);
  if (month === "undated") return items.filter((item) => !item.takenAt);
  return items.filter((item) => item.takenAt?.startsWith(month));
}

export function journalMonthTitle(month: string): string {
  if (month === "all") return "모든 기록";
  if (month === "favorites") return "즐겨찾기";
  if (month === "undated") return "날짜 없는 기록";
  return `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`;
}

export function formatJournalDate(date?: string | null, includeYear = true): string {
  if (!date || date === "날짜 없음") return "날짜 없음";
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return date;
  const weekday = new Date(year, month - 1, day).toLocaleDateString("ko-KR", { weekday: "long" });
  return `${includeYear ? `${year}년 ` : ""}${month}월 ${day}일, ${weekday}`;
}

export function mediaSummary(items: MediaItem[]): string {
  const counts = { image: 0, video: 0, audio: 0 };
  items.forEach((item) => counts[item.fileType]++);
  return [counts.image ? `사진 ${counts.image}장` : "", counts.video ? `영상 ${counts.video}개` : "", counts.audio ? `음원 ${counts.audio}개` : ""].filter(Boolean).join(" · ") || "기록 없음";
}

export function arrangeJournalItems(items: MediaItem[]): MediaItem[] {
  const featuredIndex = items.findIndex((item) => item.fileType === "image" && (item.width ?? 0) >= (item.height ?? 1) * 1.15);
  if (featuredIndex <= 0) return items;
  return [items[featuredIndex], ...items.slice(0, featuredIndex), ...items.slice(featuredIndex + 1)];
}

export function isPortraitMedia(item: MediaItem): boolean {
  const { width, height } = item;
  return item.fileType !== "audio" && typeof width === "number" && typeof height === "number"
    && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > width;
}

export function isLandscapeMedia(item: MediaItem): boolean {
  const { width, height } = item;
  return item.fileType !== "audio" && typeof width === "number" && typeof height === "number"
    && Number.isFinite(width) && Number.isFinite(height) && height > 0 && width > height;
}

export function uniqueAlbumItems(items: MediaItem[]): MediaItem[] {
  const ids = new Set<string>();
  const paths = new Set<string>();
  return items.filter((item) => {
    if (ids.has(item.id) || (item.filePath && paths.has(item.filePath))) return false;
    ids.add(item.id);
    if (item.filePath) paths.add(item.filePath);
    return true;
  });
}

function albumLayoutHash(seed: string, mediaId: string): number {
  let hash = 2166136261;
  for (const character of `${seed}:${mediaId}`) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  // Mix the upper and lower bits so adjacent numeric media IDs vary independently.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return (hash ^ (hash >>> 13)) >>> 0;
}

export function albumLeafWeight(items: MediaItem[], seed?: string): "first" | "last" | undefined {
  if (!seed || items.length < 2 || items.some(item => item.fileType !== "image")) return;
  return (albumLayoutHash(seed, items[0].id) >>> 6) % 2 ? "first" : "last";
}

export function makeAlbumSpreads(items: MediaItem[], layoutSeed?: string): { left: MediaItem[]; right: MediaItem[] }[] {
  // Collect matching ratios even when portrait and landscape records alternate.
  // Only the reader's presentation changes; saved membership/order is untouched.
  const groups = [false, true].map((portrait) => items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => isPortraitMedia(item) === portrait));
  const offsets = [0, 0];
  const spreads: { left: MediaItem[]; right: MediaItem[] }[] = [];
  function takeLeaf(): MediaItem[] {
    const first = groups[0][offsets[0]]?.index ?? Infinity;
    const second = groups[1][offsets[1]]?.index ?? Infinity;
    const group = second < first ? 1 : 0;
    const max = group === 1 ? 4 : 2;
    const entries = groups[group].slice(offsets[group], offsets[group] + max);
    // Leave short groups intact. In longer runs, give some photos more room.
    const canVary = layoutSeed && groups[group].length - offsets[group] > max
      && entries.every(({ item }) => item.fileType === "image" && (group === 1 || isLandscapeMedia(item)));
    const min = group === 1 ? 2 : 1;
    const count = canVary ? min + (albumLayoutHash(layoutSeed, entries[0].item.id) >>> 12) % (max - min + 1) : max;
    const leaf = entries.slice(0, count).map(({ item }) => item);
    offsets[group] += leaf.length;
    return leaf;
  }
  while (offsets[0] + offsets[1] < items.length) {
    const left = takeLeaf();
    const right = takeLeaf();
    spreads.push({ left, right });
  }
  return spreads;
}

export function albumLeafLayout(items: MediaItem[]): "single" | "rows" | "columns" | "grid" {
  if (items.length > 2) return "grid";
  if (items.length < 2) return "single";
  return items.some(({ fileType, width, height }) => fileType !== "audio"
    && typeof width === "number" && typeof height === "number"
    && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height >= width)
    ? "columns" : "rows";
}
