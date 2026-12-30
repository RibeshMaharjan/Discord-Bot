import assert from "node:assert/strict";
import { test } from "node:test";
import { selectYouTubeAudioFormat } from "../src/music/youtube.js";

const opus = { url: "https://example.com/opus", acodec: "opus", vcodec: "none" };
const aac = { url: "https://example.com/aac", acodec: "mp4a.40.2", vcodec: "none" };
const combined = { url: "https://example.com/video", acodec: "opus", vcodec: "vp9" };

test("prefers the highest-ranked audio-only Opus stream", () => {
  const bestOpus = { ...opus, url: "https://example.com/best-opus" };
  assert.equal(selectYouTubeAudioFormat([opus, bestOpus, aac, combined]), bestOpus);
});

test("falls back to other audio-only formats, then combined streams", () => {
  assert.equal(selectYouTubeAudioFormat([aac, combined]), aac);
  assert.equal(selectYouTubeAudioFormat([aac]), aac);
  assert.equal(selectYouTubeAudioFormat([combined]), combined);
});

test("ignores invalid, encrypted, video-only and manifest entries", () => {
  const unusable = [
    null,
    { ...opus, url: {} },
    { ...opus, url: "not-a-url" },
    { ...opus, url: "file:///tmp/audio" },
    { ...opus, acodec: "none" },
    { ...opus, vcodec: undefined },
    { ...opus, has_drm: true },
    { ...opus, protocol: "m3u8_native" },
    { ...opus, protocol: "http_dash_segments" },
    { ...opus, url: "https://example.com/manifest.mpd?token=example" },
  ];
  assert.equal(selectYouTubeAudioFormat([aac, ...unusable]), aac);
  assert.equal(selectYouTubeAudioFormat(unusable), null);
});

test("handles absent, malformed and empty format lists", () => {
  for (const formats of [undefined, null, {}, "opus", []]) {
    assert.equal(selectYouTubeAudioFormat(formats), null);
  }
});
