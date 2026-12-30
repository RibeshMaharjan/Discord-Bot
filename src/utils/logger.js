import pino from 'pino';

// Create root logger with JSON formatting and redaction
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: {
    target: 'pino-std-serializers'
  },
  formatters: {
    level: (label) => ({ level: label }),
  },
  redact: [
    {
      path: 'req.headers.authorization',
      censor: '[REDACTED]'
    },
    {
      path: 'bot.token',
      censor: '[REDACTED]'
    },
    {
      path: 'user.token',
      censor: '[REDACTED]'
    },
    {
      path: 'credentials.access_token',
      censor: '[REDACTED]'
    },
    {
      path: 'media.api_key',
      censor: '[REDACTED]'
    }
  ]
});

// Helper to log with context
export function createLogger(name) {
  return logger.child({ service: name });
}

// Export root logger for special use cases
export { logger };
