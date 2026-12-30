import assert from "node:assert/strict";
import { test } from "node:test";
import { requireSongSearchText } from "../src/utils/validation.js";

test("song titles preserve punctuation and trim surrounding spaces", () => {
  for (const title of ["Artist: Song", "Bohemian Rhapsody", "AC/DC: Live", "Mr. Brightside"]) {
    assert.equal(requireSongSearchText(`  ${title}  `), title);
  }
});

test("links and extractor directives cannot be used as song titles", () => {
  for (const query of [
    "", "   ", "https://youtu.be/abcdefghijk", "youtu.be/abcdefghijk",
    "<https://youtu.be/abcdefghijk>", "//example.com/test", "www.youtube.com/watch?v=abcdefghijk",
    "scsearch:example", "spsearch: example", "soundcloud: example", "spotify:example",
    "https: //example.com", "file:///track", "ext:example",
  ]) {
    assert.throws(() => requireSongSearchText(query), /Enter a song title/, query);
  }
});
