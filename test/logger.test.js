import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

const loggerUrl = new URL("../src/utils/logger.js", import.meta.url).href;

function runLogger(script, env = {}) {
  return execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

test("structured logs redact credentials and include logger context", () => {
  const output = runLogger(`
    import logger, { logger as namedLogger, createLogger } from ${JSON.stringify(loggerUrl)};
    logger.info({
      token: "root-secret",
      req: { headers: { authorization: "Bearer auth-secret" } },
      bot: { token: "bot-secret" },
      user: { token: "user-secret" },
      credentials: { access_token: "access-secret" },
      media: { api_key: "api-secret" },
      safe: "visible",
    }, "structured");
    namedLogger.warn({ token: "named-secret" }, "named");
    createLogger("playback").info({ token: "child-secret", guildId: "guild" }, "child");
  `);

  assert.doesNotMatch(output, /secret/);
  const records = output.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(records.length, 3);
  assert.equal(records[0].level, "info");
  assert.equal(records[0].msg, "structured");
  assert.equal(records[0].safe, "visible");
  assert.equal(records[0].token, "[REDACTED]");
  assert.equal(records[0].req.headers.authorization, "[REDACTED]");
  assert.equal(records[0].bot.token, "[REDACTED]");
  assert.equal(records[0].user.token, "[REDACTED]");
  assert.equal(records[0].credentials.access_token, "[REDACTED]");
  assert.equal(records[0].media.api_key, "[REDACTED]");
  assert.equal(records[1].level, "warn");
  assert.equal(records[1].msg, "named");
  assert.equal(records[1].token, "[REDACTED]");
  assert.equal(records[2].service, "playback");
  assert.equal(records[2].guildId, "guild");
  assert.equal(records[2].token, "[REDACTED]");
});

test("LOG_LEVEL filters structured log records", () => {
  const output = runLogger(`
    import logger from ${JSON.stringify(loggerUrl)};
    logger.info("hidden");
    logger.warn("visible");
  `, { LOG_LEVEL: "warn" });

  const records = output.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(records.length, 1);
  assert.equal(records[0].level, "warn");
  assert.equal(records[0].msg, "visible");
});
