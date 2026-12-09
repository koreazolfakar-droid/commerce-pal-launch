import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
test("voice messages support local speed changes and exclusive playback", async () => {
  const [player, composer, viewer] = await Promise.all(["src/components/support/SupportVoicePlayer.tsx","src/components/support/SupportMediaComposer.tsx","src/components/support/SupportMediaMessage.tsx"].map(read));
  assert.match(player,/\[1, 1\.5, 2\]/);
  assert.match(player,/activeVoice && activeVoice !== element\) activeVoice\.pause\(\)/);
  assert.match(player,/element\?\.pause\(\)/);
  assert.match(composer,/<SupportVoicePlayer url=\{preview\}/);
  assert.match(viewer,/<SupportVoicePlayer url=\{url\}/);
  // Waveform decoding may fetch the already-authorized attachment URL in memory.
  // It must never persist the URL or audio bytes in browser storage.
  assert.match(player,/fetch\(url,\s*\{signal:\s*controller\.signal\}\)/);
  assert.match(player,/response\.body\.getReader\(\)/);
  assert.match(player,/reader\.cancel\(/);
  assert.match(player,/controller\.abort\(\)/);
  assert.doesNotMatch(player,/localStorage|sessionStorage/);
});
test("voice recording pause, resume and cancel retain the hard timeout and scan gate", async () => {
  const composer = await read("src/components/support/SupportMediaComposer.tsx");
  assert.match(composer,/current\.pause\(\)/);
  assert.match(composer,/current\.resume\(\)/);
  assert.match(composer,/stopRecording\(true\)/);
  assert.match(composer,/setTimeout\(\(\)=>stopRecording\(\),SUPPORT_VOICE_MAX_MS\)/);
  assert.match(composer,/queued\.data!=="approved"/);
  assert.match(composer,/window\.clearInterval\(id\)/);
});

test("voice recording releases microphone tracks and timers on cancel and unmount", async () => {
  const composer = await read("src/components/support/SupportMediaComposer.tsx");
  assert.match(composer,/function stopRecording\(cancel = false\)/);
  assert.match(composer,/if \(cancel\) current\.onstop = \(\) =>/);
  assert.match(composer,/stream\.current\?\.getTracks\(\)\.forEach\(track=>track\.stop\(\)\)/);
  assert.match(composer,/window\.clearTimeout\(timer\.current\)/);
  assert.match(composer,/recorder\.current\.onstop=null; recorder\.current\.stop\(\)/);
  assert.match(composer,/return \(\)=>URL\.revokeObjectURL\(url\)/);
});
