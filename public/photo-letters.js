// One disposable classic Worker per explicitly requested photo. No paths,
// IndexedDB cache, remote models, telemetry or OCR text in the logs.
importScripts("/photo-text/tesseract-core-lstm.js");
self.onmessage = async ({data:png}) => {
  try {
    const [core,response] = await Promise.all([
      TesseractCore({locateFile:()=>"/photo-text/tesseract-core-lstm.wasm",
        TesseractProgress:()=>{}, print:()=>{}, printErr:()=>{}}),
      fetch("/photo-text/kor.traineddata"),
    ]);
    if (!response.ok) throw Error();
    core.FS.writeFile("kor.traineddata",new Uint8Array(await response.arrayBuffer()));
    core.FS.writeFile("/input",new Uint8Array(png));
    const api = new core.TessBaseAPI();
    if (api.Init(".","kor",1)!==0) throw Error();
    api.SetPageSegMode(11);
    if (api.SetImageFile(0,0)!==0 || api.Recognize(null)!==0) throw Error();
    const text = api.GetUTF8Text().trim().slice(0,1200);
    self.postMessage({letters:api.MeanTextConf()>=45 ? text : ""});
    api.End();
    core.destroy(api);
  } catch { self.postMessage({error:true}); }
  finally { self.close(); }
};
