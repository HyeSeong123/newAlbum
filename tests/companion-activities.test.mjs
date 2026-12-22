import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { modelUrl } from "../scripts/ts-module-loader.mjs";

const { COMPANION_ACTIONS, GOMI_PLAY_CHOICES, companionActionLabel, companionDisturbsSleep, emptyCompanionMemory, performCompanionActivity, readCompanionMemory,
  saveCompanionMemory, buildCompanionPrompt } = await import(await modelUrl("features/characters/companionActivities.ts"));
const { generateCompanionLine, cleanCompanionGeneratedText } = await import(await modelUrl("features/characters/companionLlm.ts"));
const definitions = JSON.parse(readFileSync(new URL("../src/features/characters/data/characterDefinitions.json", import.meta.url), "utf8"));
const owned = definition => ({
  id: definition.id, customName: null, affection: 10, growthStage: 6, regionPhotoCount: 0,
  isMain: true, unlockedAt: "", createdAt: "", updatedAt: "",
});

test("all 17 distinct personalities react to each of the five shared Home actions", () => {
  assert.equal(definitions.length, 17);
  assert.equal(COMPANION_ACTIONS.length, 5);
  for (const action of COMPANION_ACTIONS) {
    const lines = definitions.map(definition => {
      const previous = emptyCompanionMemory();
      if (definition.id === "grape") previous.bakery = action === "play" ? "filled" : "baked";
      const reply = performCompanionActivity(definition, previous, action, 10, "2026-10-25");
      assert.ok(reply.line.length >= 2, definition.type);
      assert.equal(reply.memory.history.length, 1);
      assert.equal(reply.memory.history[0].action, action);
      return reply.line;
    });
    assert.equal(new Set(lines).size, 17, "character-specific: " + action);
  }
  assert.equal(companionActionLabel(definitions[0], "treat"), "간식 주기");
  assert.equal(companionActionLabel(definitions[1], "treat"), "물 주기");
});

test("each friend has fitting choices and authored actions retain the saved activity keys", () => {
  for (const def of definitions.filter(friend => friend.id !== "gomi")) {
    const special = Object.entries(def.specialActivities ?? {});
    assert.ok(special.length >= 2, def.id);
    const labels = COMPANION_ACTIONS.map(action => companionActionLabel(def, action));
    assert.equal(new Set(labels).size, COMPANION_ACTIONS.length, def.id);
    for (const [action, activity] of special) {
      assert.ok(activity.label.length <= 12, activity.label);
      const previous = emptyCompanionMemory();
      const first = performCompanionActivity(def, previous, action, 10, "2026-11-22");
      if (def.id === "grape" && action !== "treat") {
        assert.equal(first.memory, previous);
        continue;
      }
      if (activity.scene.id === "training") continue;
      assert.deepEqual(first.memory.history, [{action, day:"2026-11-22", activityId:activity.scene.id}]);
      assert.deepEqual(previous.history, []);
      assert.equal(companionActionLabel(def, action), activity.label);
      if (activity.scene.ai) {
        assert.equal(def.id, "apple");
        assert.notEqual(first.authored, true);
        assert.ok(first.aiAction);
        continue;
      }
      assert.equal(first.authored, true);
      assert.equal(first.line, activity.replies[0]);
      assert.notEqual(performCompanionActivity(def, first.memory, action, 10, "2026-11-22").line, first.line);
    }
  }
});

test("bread filling survives across actions and baking advances the recipe only once", () => {
  const bread = definitions.find(friend => friend.id === "grape");
  const day = "2026-11-22";
  const empty = emptyCompanionMemory();
  assert.equal(performCompanionActivity(bread, empty, "play", 45, day).memory, empty);
  const filled = performCompanionActivity(bread, empty, "treat", 45, day);
  assert.equal(filled.memory.bakery, "filled");
  assert.equal(filled.memory.energy, empty.energy);
  const baked = performCompanionActivity(bread, filled.memory, "play", 45, day);
  assert.equal(baked.memory.bakery, "baked");
  assert.deepEqual(baked.memory.history.map(entry=>entry.activityId), ["fill-bread","bake-bread"]);
  assert.equal(performCompanionActivity(bread, baked.memory, "play", 45, day).memory, baked.memory);
  assert.equal(performCompanionActivity(bread, filled.memory, "walk", 45, day).memory, filled.memory);
  assert.equal(performCompanionActivity(bread, baked.memory, "walk", 45, day).memory.history.at(-1).activityId,"pack-bread");
});

test("regional gifts and reactions describe the current character artwork", () => {
  for (const [id, action, phrase] of [
    ["ginkgo","pet","뚜껑"], ["camellia","treat","새우 과자"],
    ["pear","pet","지느러미"], ["jujube","pet","호두 껍데기"], ["chestnut","treat","잔뿌리"], ["persimmon","rest","꽃잎"],
  ]) {
    const def=definitions.find(character=>character.id===id);
    const reply=performCompanionActivity(def,emptyCompanionMemory(),action,10,"2026-11-21");
    assert.ok(reply.line.includes(phrase), id);
    assert.ok(buildCompanionPrompt(def,owned(def),emptyCompanionMemory(),action).system.includes(def.appearance));
  }
  assert.equal(companionActionLabel(definitions.find(def=>def.id==="camellia"),"treat"),"새우 과자 주기");
  assert.equal(companionActionLabel(definitions.find(def=>def.id==="chestnut"),"treat"),"물 주기");
});

test("Dorongi chooses all seven training events, skips the last one, and preserves earlier hat records", () => {
  const dorongi = definitions.find(friend => friend.id === "apple");
  const day = "2026-11-22";
  const previous = emptyCompanionMemory();
  previous.history.push({ action:"pet", day, activityId:"straighten-hat" });
  const choose = (history, roll) => performCompanionActivity(dorongi, history, "pet", 44, day, { random:() => roll });
  const titles = ["지붕 뛰어넘기", "낙법 연습하기", "담장 넘기", "소리 없이 뛰기", "팔굽혀펴기", "스쿼트", "러닝"];
  assert.equal(companionActionLabel(dorongi, "pet"), "훈련하기");
  for (const [index, title] of titles.entries()) {
    const reply = choose(previous, (index + .5) / titles.length);
    assert.equal(reply.training.title, title);
    assert.equal(reply.authored, true);
    assert.ok(reply.line.length >= 2);
    assert.deepEqual(reply.memory.history, [previous.history[0], { action:"pet", day, activityId:reply.training.id }]);
    const prompt = buildCompanionPrompt(dorongi, owned(dorongi), reply.memory, "walk");
    assert.ok(prompt.system.includes(title));
    assert.ok(prompt.system.includes("갓 매만지기"));
  }
  const first = choose(previous, 0);
  assert.notEqual(choose(first.memory, 0).training.id, first.training.id);
  const selected = performCompanionActivity(dorongi, previous, "pet", 44, day, { trainingId:"training-squats", random:()=>0 });
  assert.equal(selected.training.title, "스쿼트");
  assert.equal(selected.memory.history.at(-1).activityId, "training-squats");
  assert.deepEqual(previous.history, [{action:"pet",day,activityId:"straighten-hat"}]);
});

test("Gomi stays guarded at low affection and affectionate at high affection", () => {
  const gomi = definitions[0];
  for (const action of COMPANION_ACTIONS) {
    const cold = performCompanionActivity(gomi, emptyCompanionMemory(), action, 0, "2026-10-25");
    const warm = performCompanionActivity(gomi, emptyCompanionMemory(), action, 90, "2026-10-25");
    assert.notEqual(cold.line, warm.line);
  }
});

test("Gomi likes walks but keeps her distance until bonded, even on repeated walks", () => {
  const gomi = definitions[0];
  for (const affection of [0, 20, 30, 60, 90]) {
    const start = performCompanionActivity(gomi, emptyCompanionMemory(), "walk", affection, "2026-11-01");
    assert.doesNotMatch(start.line, /나가기 싫어|산책.*귀찮|걷기.*귀찮/);
    const repeated = performCompanionActivity(gomi, start.memory, "walk", affection, "2026-11-01");
    if (affection < 60) {
      assert.match(start.line, /너랑\?|먼저 가|떨어져/);
      assert.doesNotMatch(repeated.line, /기다리게|앞장설게|준비/);
    } else assert.match(repeated.line, /나가|목줄|준비/);
    assert.equal(repeated.memory.history.length, 2);
  }
});

test("unavailable play never spends energy or records a choice, including stale game selections", () => {
  for (const sleeping of [false, true]) for (const energy of [0,1,2,5]) {
    const memory = {...emptyCompanionMemory(), energy};
    for (const playChoice of [undefined, ...GOMI_PLAY_CHOICES]) {
      const reply = performCompanionActivity(definitions[0], memory, "play", 15, "2026-12-15", {sleeping, playChoice});
      if (sleeping || energy < 2) {
        assert.equal(reply.memory, memory);
        assert.equal(reply.aiAction, undefined);
        assert.equal(reply.line, "");
      } else {
        assert.equal(reply.memory.energy, energy - 1);
        assert.equal(reply.memory.history.length, 1);
        assert.equal(reply.aiAction, playChoice?.scene.id);
      }
    }
  }
});

test("sleeping Gomi stays sleepy or irritated instead of accepting awake activities", () => {
  const gomi = definitions[0];
  for (const action of ["walk", "pet"]) {
    const reply = performCompanionActivity(gomi, emptyCompanionMemory(), action, 20, "2026-10-25", { sleeping:true });
    assert.equal(reply.memory.mood, "irritated", action);
    assert.equal(reply.memory.history.at(-1).action, action);
    assert.notEqual(reply.line, performCompanionActivity(gomi, emptyCompanionMemory(), action, 20, "2026-10-25").line);
  }
  const rest = performCompanionActivity(gomi, emptyCompanionMemory(), "rest", 20, "2026-10-25", { sleeping:true });
  assert.equal(rest.memory.mood, "sleepy");
});
test("offering food wakes drowsy Gomi gently but does not feed or energize an exhausted sleeper",()=>{
 const gomi=definitions[0];
 const drowsy=performCompanionActivity(gomi,{...emptyCompanionMemory(),energy:1},'treat',75,'2026-11-15',{sleeping:true});
 assert.equal(drowsy.memory.mood,'curious');assert.equal(drowsy.memory.energy,1);
 const tired=performCompanionActivity(gomi,{...emptyCompanionMemory(),energy:0},'treat',75,'2026-11-15',{sleeping:true});
 assert.equal(tired.memory.mood,'sleepy');assert.equal(tired.memory.energy,0);
 assert.equal(companionDisturbsSleep('treat',true),false);
 assert.equal(companionDisturbsSleep('pet',true),true);
 assert.equal(companionDisturbsSleep('rest',true),false);
});

test("actions vary when repeated and only change their own bounded memory", () => {
  const def = definitions[1];
  let state = emptyCompanionMemory();
  let previous = "";
  for (let i = 0; i < 20; i++) {
    const reply = performCompanionActivity(def, state, "walk", 80, "2026-10-25");
    if (i === 1) assert.notEqual(reply.line, previous);
    assert.equal(reply.memory.history.length, Math.min(12, i + 1));
    assert.equal(reply.memory.energy, Math.max(0, 3 - i - 1));
    previous = reply.line; state = reply.memory;
  }
  assert.equal(state.mood, "curious");
  assert.equal(state.energy, 0);
  assert.equal(performCompanionActivity(def, state, "rest", 80, "2026-10-25").memory.energy, 2);
  assert.equal(def.growthConditions.stage6, 60);
});

test("per-character storage survives reuse; corrupt input never breaks Home", () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
  const friend = "companion-memory-unit-test";
  const newMemory = performCompanionActivity(definitions[3], emptyCompanionMemory(), "play", 50, "2026-10-25").memory;
  assert.equal(saveCompanionMemory(friend, newMemory, storage), true);
  assert.deepEqual(readCompanionMemory(friend, storage), newMemory);
  const other = readCompanionMemory("companion-memory-other-test", storage);
  assert.deepEqual(other, emptyCompanionMemory());
  const badKey = "gamjassak:companion:v1:companion-memory-corrupted-test";
  data.set(badKey, '{"version":1,"energy":"NaN"}');
  assert.deepEqual(readCompanionMemory("companion-memory-corrupted-test", storage), emptyCompanionMemory());
});

test("language model prompt contains personality and recent Home actions, not photos or GPS data", () => {
  const def = definitions[2];
  const memory = performCompanionActivity(def, emptyCompanionMemory(), "play", 60, "2026-10-25").memory;
  const prompt = buildCompanionPrompt(def, { ...owned(def), affection: 90, customName: "우리 새싹" }, memory, "walk");
  assert.match(prompt.system, /우리 새싹/);
  assert.match(prompt.system, /장난기/);
  assert.match(prompt.system, /2026-10-25/);
  assert.match(prompt.user, /함께 산책/);
  assert.match(prompt.system, /GPS/);
});

test("LLM adapter never claims on-device generation without a native generator", async () => {
  const def = definitions[2];
  const memory = emptyCompanionMemory();
  const result = await generateCompanionLine(def, owned(def), memory, "walk", "기존 대사");
  assert.deepEqual(result, { source: "local-rules", line: "기존 대사" });
  const mocked = await generateCompanionLine(def, owned(def), memory, "walk", "기존 대사",
    async prompt => { assert.ok(prompt.system.includes(def.personality.archetype)); return "<think>internal</think>형이 같이 가 줄게!"; });
  assert.deepEqual(mocked, { source: "on-device", line: "형이 같이 가 줄게!" });
  const invalid = await generateCompanionLine(def, owned(def), memory, "walk", "기존 대사", async () => "");
  assert.equal(invalid.source, "local-rules");
  assert.equal(cleanCompanionGeneratedText("<|im_start|>assistant\n안녕!<|im_end|>user: 다음 질문"), "안녕!");
});
