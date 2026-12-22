import {modelUrl} from './ts-module-loader.mjs';
const {gomiReplyMode}=await import(await modelUrl(new URL('../src/features/characters/companionActivities.ts',import.meta.url)));

// Share Home's invitation and sleep rules. Keep the explicit PC comfort scenes.
export function ownReplyMode(input){
 if(input.characterId!=='gomi'||['cold','unwell'].includes(input.condition))return 'spoken';
 return gomiReplyMode(input.affection,input.action,input.sleeping,input.energy);
}
