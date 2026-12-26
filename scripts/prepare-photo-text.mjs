import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';

const dest = new URL('../public/photo-text/',import.meta.url);
const core = new URL('../node_modules/tesseract.js-core/',import.meta.url);
const url = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/kor.traineddata';
const manifest = {
  'tesseract-core-lstm.js':'48a3ee8e00924cb8c7f0cc0d099b1318fea120af56b3ee8fb3a70dd2311806c2',
  'tesseract-core-lstm.wasm':'220e2e87551edccb85519796a170469f8ab2a8055216789e3b8b1ada18b7bc2b',
  'kor.traineddata':'6b85e11d9bbf07863b97b3523b1b112844c43e713df8b66418a081fd1060b3b2',
};
await mkdir(dest,{recursive:true});
for(const [file,sha] of Object.entries(manifest)) {
  const target=new URL(file,dest);
  let bytes;
  if (file==='kor.traineddata') {
    try {bytes=await readFile(target);}
    catch {
      for (let attempt=0;attempt<3;attempt++) {
        try {
          const response=await fetch(url,{signal:AbortSignal.timeout(30_000)});
          if(!response.ok)throw new Error('Korean OCR asset unavailable: '+response.status);
          bytes=Buffer.from(await response.arrayBuffer());
          break;
        } catch(error) { if(attempt===2)throw error; }
      }
    }
  } else bytes=await readFile(new URL(file,core));
  if(createHash('sha256').update(bytes).digest('hex')!==sha) throw new Error('OCR integrity check failed: '+file);
  await writeFile(target,bytes);
}
await writeFile(new URL('NOTICE.txt',dest),
  'tesseract.js-core 6.1.2 (LSTM, https://github.com/naptha/tesseract.js-core)\n'+
  'Korean tessdata_fast model (Apache-2.0): '+url+'\n'+JSON.stringify(manifest,null,2)+'\n'+
  await readFile(new URL('LICENSE',core),'utf8'));
