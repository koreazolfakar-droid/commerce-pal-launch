import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const player = await readFile(new URL("../src/components/support/SupportVoicePlayer.tsx", import.meta.url), "utf8");

test("support voice player derives a bounded waveform from decoded audio samples", () => {
  assert.match(player, /const WAVEFORM_BUCKETS = 48/);
  assert.match(player, /context\.decodeAudioData\(bytes\)/);
  assert.match(player, /declaredLength > SUPPORT_ATTACHMENT_MAX_BYTES/);
  assert.match(player, /response\.body\?\.cancel\(/);
  assert.match(player, /total > SUPPORT_ATTACHMENT_MAX_BYTES/);
  assert.match(player, /response\.body\.getReader\(\)/);
  assert.match(player, /await reader\.cancel\(/);
  assert.match(player, /decoded\.getChannelData\(0\)/);
  assert.match(player, /Math\.max\(peak, Math\.abs\(samples\[cursor\]\)\)/);
  assert.match(player, /data-testid="support-voice-waveform"/);
  assert.match(player, /waveform\.map\(\(height, index\)/);
});

test("compressed voice data is rejected when decoded duration or PCM shape exceeds limits", () => {
  assert.match(player, /decoded\.duration \* 1000 > SUPPORT_VOICE_MAX_MS/);
  assert.match(player, /decoded\.sampleRate > MAX_DECODED_SAMPLE_RATE/);
  assert.match(player, /decoded\.numberOfChannels > MAX_DECODED_CHANNELS/);
  assert.match(player, /decoded\.length > MAX_DECODED_SAMPLE_RATE \* SUPPORT_VOICE_MAX_MS \/ 1000/);
  assert.match(player, /Decoded voice preview exceeds resource limits/);
});

test("waveform decoding failure leaves native playback available and never stores audio bytes", () => {
  assert.match(player, /catch \{\s*if \(!cancelled\) setWaveform\(null\);\s*\}/);
  assert.match(player, /<audio ref=\{audio\} controls src=\{url\}/);
  assert.match(player, /preload="metadata"/);
  assert.match(player, /controller\.abort\(\)/);
  assert.match(player, /context\.close\(\)/);
});

test("voice playback remains exclusive and retains explicit playback-speed controls", () => {
  assert.match(player, /if \(activeVoice && activeVoice !== element\) activeVoice\.pause\(\)/);
  assert.match(player, /const speeds = \[1, 1\.5, 2\]/);
  assert.match(player, /data-testid="support-voice-speed"/);
  assert.match(player, /element\.playbackRate = speed/);
});
