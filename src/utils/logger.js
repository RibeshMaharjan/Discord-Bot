import pino from "pino";

// Running a test file directly with Node leaves NODE_ENV unset.
const isTest = process.env.NODE_ENV === "test" || /\.test\.[jt]s$/.test(process.argv[1] ?? "");
const level = isTest ? "silent" : process.env.LOG_LEVEL || "info";
const validLevel = level === "silent" || Object.hasOwn(pino.levels.values, level);

const logger = pino({
  level: validLevel ? level : "info",
  formatters: {
    level: (label) => ({ level: label }),
  },
  redact: {
    paths: [
      "token",
      "TOKEN",
      "interaction.token",
      "webhook.token",
      "headers.authorization",
      "headers.Authorization",
      "req.headers.Authorization",
      "client.token",
      "req.headers.authorization",
      "bot.token",
      "user.token",
      "credentials.access_token",
      "media.api_key",
    ],
    censor: "[REDACTED]",
  },
});

// Pino includes invalid level values in its exception. Keep configuration values out of diagnostics.
if (!validLevel) logger.warn("Invalid LOG_LEVEL. Using info.");

export default logger;
