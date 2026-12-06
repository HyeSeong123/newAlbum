import { readFile } from 'node:fs/promises';
import { stdin } from 'node:process';
import { modelUrl } from '../../../scripts/ts-module-loader.mjs';
import { ownReplyMode } from '../../../scripts/own-reply-policy.mjs';

const { loadOwnModel, generateOwnLine, ownSceneKey } = await import(await modelUrl(
  new URL('../../../src/features/characters/ownAi/engine.ts', import.meta.url),
));
let text = '';
for await (const chunk of stdin.setEncoding('utf8')) text += chunk;
const input = JSON.parse(text);
const [standard, candidate] = process.argv.slice(2);

const seed = Math.floor(Math.random() * 0x7fffffff) || 1;
async function response(file) {
  try {
    const model = loadOwnModel(JSON.parse(await readFile(file, 'utf8')));
    if (ownReplyMode(input) === 'nonverbal'
        && (!model.shortReactions || !model.scenes.has(ownSceneKey(input, model.affinityLevels)))) {
      return { status: 'nonverbal' };
    }
    return { status: 'ok', line: generateOwnLine(model, input, seed) };
  } catch (error) {
    return { status: 'error', code: error.message };
  }
}

console.log(JSON.stringify({
  standard: await response(standard),
  candidate: candidate ? await response(candidate) : null,
}));
