import type { SavedAlbum } from "../../types/media";
import { albumContents } from "./albumContent";

/** Use the original saved album, not the combined reading view.
 * Never pass reader-only diary pages, image bytes, paths or GPS coordinates.
 */
export function albumIntroductionText(album: SavedAlbum): { sections: string[]; hasStory: boolean } {
  const sections: string[] = [];
  const add = (label: string, value?: string) => {
    const text = value?.trim();
    if (text) sections.push(`${label}: ${text}`);
  };
  add("앨범 제목", album.title);
  add("앨범 설명", album.description);
  const photos = album.items.filter(item => item.fileType === "image");
  const byId = new Map(photos.map(item => [item.id, item]));
  const entries = albumContents(album);
  const used = new Set<string>();
  for (const entry of entries) {
    if (entry.id.startsWith("diary-")) continue;
    if (entry.kind === "CHAPTER" || entry.kind === "TEXT") {
      add(entry.kind === "CHAPTER" ? "챕터 제목" : "편지 제목", entry.title);
      add(entry.kind === "CHAPTER" ? "챕터 내용" : "편지 내용", entry.body);
    } else {
      const media = byId.get(entry.mediaId ?? "");
      if (!media || used.has(media.id)) continue;
      used.add(media.id);
      add("사진 제목", media.title);
      add("사진 설명", media.comment);
    }
  }
  // Older albums may have media absent from a saved contents sequence.
  for (const media of photos) {
    if (used.has(media.id)) continue;
    add("사진 제목", media.title);
    add("사진 설명", media.comment);
  }
  return { sections, hasStory: sections.some(section => !section.startsWith("앨범 제목:")) };
}
