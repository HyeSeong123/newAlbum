import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { MediaItem } from "../../types/media";
import { getMediaSource } from "../../components/MediaVisual";
import { isTauriRuntime } from "../../services/tauriMediaService";
import { runAI } from "../ai/runtime";
import { describeImage } from "../pets/engine/client";
import { normalizeLocalFilePath } from "../media/mediaSource";
import type { PhotoNote } from "./records";

export type Suggestion = Partial<Pick<PhotoNote,"text"|"tags"|"letters"|"title">>;

function localOnly(source:string|null) {
  if (!source) throw Error("MISSING_PHOTO");
  const url = new URL(source,location.href);
  if (url.origin!==location.origin && url.protocol!=="asset:" && !["http://asset.localhost","https://asset.localhost"].includes(url.origin)) {
    throw Error("INVALID_PHOTO");
  }
  return url.href;
}

async function readLetters(item:MediaItem,signal:AbortSignal) {
  const response = await fetch(localOnly(getMediaSource(item)),{signal,redirect:"error"});
  if (!response.ok) throw Error("PHOTO_UNAVAILABLE");
  const blob = await response.blob();
  if (blob.size>40*1024*1024) throw Error("PHOTO_TOO_LARGE");
  signal.throwIfAborted();
  const width = item.width ?? 0, height = item.height ?? 0;
  const resize = Math.max(width,height)>1600 ? (width>=height ? {resizeWidth:1600} : {resizeHeight:1600}) : {};
  const bitmap = await createImageBitmap(blob,{imageOrientation:"from-image",...resize});
  let png:ArrayBuffer;
  try {
    signal.throwIfAborted();
    const ratio = Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*ratio)),Math.max(1,Math.round(bitmap.height*ratio)));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("NO_CANVAS");
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    png = await (await canvas.convertToBlob({type:"image/png"})).arrayBuffer();
  } finally { bitmap.close(); }
  signal.throwIfAborted();
  return new Promise<Suggestion>((resolve,reject)=>{
    const worker = new Worker("/photo-letters.js");
    const finish = () => {worker.terminate();signal.removeEventListener("abort",abort);};
    const abort = () => {finish();reject(new Error("OCR_CANCELLED"));};
    worker.onmessage = ({data})=>{
      finish();
      if (typeof data.letters==="string") resolve({letters:data.letters});
      else reject(new Error("OCR_FAILED"));
    };
    worker.onerror=worker.onmessageerror=abort;
    signal.addEventListener("abort",abort,{once:true});
    try { worker.postMessage(png,[png]); } catch {abort();}
  });
}
export async function analyze(item: MediaItem, letters:boolean,signal:AbortSignal): Promise<Suggestion> {
  signal.throwIfAborted();
  if (item.fileType!=="image") throw Error("NOT_A_PHOTO");
  if (letters) return runAI("letters",()=>readLetters(item,signal),signal);
  const src = isTauriRuntime() && !item.previewUrl
    ? convertFileSrc(normalizeLocalFilePath(await invoke<string>("pet_thumbnail",{id:Number(item.id)})))
    : getMediaSource(item);
  signal.throwIfAborted();
  return describeImage(localOnly(src),signal);
}
