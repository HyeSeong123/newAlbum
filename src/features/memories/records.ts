import type { MediaItem, SavedAlbum } from "../../types/media";
import type { DiaryEntry } from "../diary/diaryModel";

export type Source = { kind: "album"; album: SavedAlbum } | { kind: "diary"; diary: DiaryEntry };
export type PhotoNote = { id: string; stamp: string; title: string; text: string; tags: string; letters: string };
export const categories = ["추억", "중요한 사람", "반려동물", "직접 알려준 이야기"] as const;
export type Memory = {
  kind: Source["kind"]; id: string; stamp: string; character: string; count: number;
  category: typeof categories[number]; note: string;
};
export type Notebook = { photos: PhotoNote[]; memories: Memory[] };
export const emptyBook: Notebook = { photos: [], memories: [] };
export const storageKey = "gamjassak:memory-book:v1";
export const enabledKey = "gamjassak:assistant-enabled:v1";
export const maxMemories = 100;
export const maxPhotos = 2000;

export function sourceRef(source: Source) {
  return source.kind === "album"
    ? { kind: source.kind, id: source.album.id, stamp: source.album.createdAt ?? "" }
    : { kind: source.kind, id: String(source.diary.id), stamp: "" };
}
export function sameMemory(a: Memory, b: ReturnType<typeof sourceRef> & {character: string}) {
  return a.kind === b.kind && a.id === b.id && a.character === b.character && a.stamp === b.stamp;
}
export function parseBook(raw: string | null): Notebook {
  if (!raw) return emptyBook;
  const book = JSON.parse(raw);
  const str = (s: unknown, n = 128) => typeof s === "string" && s.length <= n;
  if (!Array.isArray(book?.photos) || !Array.isArray(book?.memories)
      || book.photos.length > maxPhotos || book.memories.length > maxMemories
      || !book.photos.every((p: PhotoNote) => str(p?.id) && str(p.stamp) && str(p.title,120)
        && str(p.text,500) && str(p.tags,180) && str(p.letters,1200))
      || !book.memories.every((m: Memory) => str(m?.id) && str(m.stamp) && str(m.character)
        && ["album","diary"].includes(m.kind) && categories.includes(m.category) && str(m.note,180)
        && Number.isSafeInteger(m.count) && m.count > 0)) throw new Error("INVALID_MEMORY_BOOK");
  return book;
}

// Only reconcile after all three source lists loaded successfully.
export function reconcile(book: Notebook, items: Map<string, MediaItem>, albums: SavedAlbum[], diaries: DiaryEntry[]): Notebook {
  if (!book.photos.length && !book.memories.length) return book;
  const albumDates = new Map(albums.map(a => [a.id, a.createdAt ?? ""]));
  const diaryIds = new Set(diaries.map(d => String(d.id)));
  const memories = book.memories.filter(m => m.kind === "album" ? albumDates.get(m.id) === m.stamp : diaryIds.has(m.id));
  const photos = book.photos.filter(p => {
    const item = items.get(p.id);
    return item?.fileType === "image" && (item.registeredAt ?? "") === p.stamp;
  });
  return memories.length === book.memories.length && photos.length === book.photos.length ? book : { photos, memories };
}
export function noteText(note?: PhotoNote) {
  return note ? [note.title,note.text,note.tags,note.letters].filter(Boolean).join(" · ") : "";
}
export function introductionNote(book: Notebook, source: Source, character: string): Memory {
  const key = { ...sourceRef(source), character };
  const prev = book.memories.find(m => sameMemory(m,key));
  return { ...key, count: (prev?.count ?? 0) + 1, note: prev?.note ?? "", category: prev?.category ?? "추억" };
}
