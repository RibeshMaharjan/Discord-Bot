import pino from "pino";

// Create root logger with JSON formatting and credential redaction.
const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  formatters: {
    level: (label) => ({ level: label }),
  },
  redact: {
    paths: [
      "token",
      "req.headers.authorization",
      "bot.token",
      "user.token",
      "credentials.access_token",
      "media.api_key",
    ],
    censor: "[REDACTED]",
  },
});

// Helper to log with context.
export function createLogger(name) {
  return logger.child({ service: name });
}

export default logger;
export { logger };
