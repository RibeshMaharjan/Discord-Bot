import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { loadAnnouncementSettings } from "../src/announcement-settings.js";

const GUILD_ID = "1079103180853497966";
const OTHER_GUILD_ID = "1079103180853497967";
const CHANNEL_ID = "1079103180853497968";
const OTHER_CHANNEL_ID = "1079103180853497969";

async function createTestDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "announcement-settings-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("settings start empty and persist across loads", async (t) => {
  const directory = await createTestDirectory(t);
  const path = pathToFileURL(join(directory, "data", "announcement-channels.json"));
  const settings = await loadAnnouncementSettings(path);

  assert.equal(settings.getChannelId(GUILD_ID), undefined);
  await settings.setChannelId(GUILD_ID, CHANNEL_ID);
  assert.equal(settings.getChannelId(GUILD_ID), CHANNEL_ID);

  const reloaded = await loadAnnouncementSettings(path);
  assert.equal(reloaded.getChannelId(GUILD_ID), CHANNEL_ID);
  assert.equal(reloaded.getChannelId(OTHER_GUILD_ID), undefined);
});

test("concurrent updates preserve other guilds and apply in call order", async (t) => {
  const directory = await createTestDirectory(t);
  const path = join(directory, "announcement-channels.json");
  const settings = await loadAnnouncementSettings(path);

  await Promise.all([
    settings.setChannelId(GUILD_ID, CHANNEL_ID),
    settings.setChannelId(OTHER_GUILD_ID, CHANNEL_ID),
    settings.setChannelId(GUILD_ID, OTHER_CHANNEL_ID),
  ]);

  const reloaded = await loadAnnouncementSettings(path);
  assert.equal(reloaded.getChannelId(GUILD_ID), OTHER_CHANNEL_ID);
  assert.equal(reloaded.getChannelId(OTHER_GUILD_ID), CHANNEL_ID);
});

test("a failed atomic replacement preserves the last saved setting and allows retry", async (t) => {
  const directory = await createTestDirectory(t);
  const path = join(directory, "announcement-channels.json");
  const previousFile = join(directory, "previous.json");
  const obstruction = join(directory, "blocked-directory");
  const settings = await loadAnnouncementSettings(path);
  await settings.setChannelId(GUILD_ID, CHANNEL_ID);

  await rename(path, previousFile);
  await mkdir(path);
  await assert.rejects(settings.setChannelId(GUILD_ID, OTHER_CHANNEL_ID));
  assert.equal(settings.getChannelId(GUILD_ID), CHANNEL_ID);
  assert.deepEqual((await readdir(directory)).sort(), ["announcement-channels.json", "previous.json"]);

  await rename(path, obstruction);
  await rename(previousFile, path);
  await settings.setChannelId(GUILD_ID, OTHER_CHANNEL_ID);
  const reloaded = await loadAnnouncementSettings(path);
  assert.equal(reloaded.getChannelId(GUILD_ID), OTHER_CHANNEL_ID);
});

test("onboarded guilds persist without a channel", async (t) => {
  const directory = await createTestDirectory(t);
  const path = pathToFileURL(join(directory, "data", "announcement-channels.json"));
  const settings = await loadAnnouncementSettings(path);

  assert.equal(settings.isOnboarded(GUILD_ID), false);
  await settings.setOnboarded(GUILD_ID);
  assert.equal(settings.isOnboarded(GUILD_ID), true);
  assert.equal(settings.getChannelId(GUILD_ID), undefined);

  const reloaded = await loadAnnouncementSettings(path);
  assert.equal(reloaded.isOnboarded(GUILD_ID), true);
  assert.equal(reloaded.getChannelId(GUILD_ID), undefined);

  await settings.setChannelId(GUILD_ID, CHANNEL_ID);
  const withChannel = await loadAnnouncementSettings(path);
  assert.equal(withChannel.getChannelId(GUILD_ID), CHANNEL_ID);
  assert.equal(withChannel.isOnboarded(GUILD_ID), true);
});

test("settings reject malformed files and invalid Discord IDs", async (t) => {
  const directory = await createTestDirectory(t);
  const path = join(directory, "announcement-channels.json");
  const settings = await loadAnnouncementSettings(path);

  assert.throws(() => settings.getChannelId("0"), /Guild ID/);
  await assert.rejects(settings.setChannelId(GUILD_ID, 42), /Channel ID/);
  await assert.rejects(settings.setChannelId(GUILD_ID, "18446744073709551616"), /Channel ID/);
  assert.deepEqual(await readdir(directory), []);

  for (const [contents, errorType] of [
    ["{", SyntaxError],
    ["null", TypeError],
    ["[]", TypeError],
    [JSON.stringify({ invalid: CHANNEL_ID }), TypeError],
    [JSON.stringify({ [GUILD_ID]: 42 }), TypeError],
    [JSON.stringify({ [GUILD_ID]: "invalid" }), TypeError],
    [JSON.stringify({ [GUILD_ID]: "18446744073709551616" }), TypeError],
  ]) {
    await writeFile(path, contents);
    await assert.rejects(loadAnnouncementSettings(path), errorType);
  }
});
