const DEFAULT_MESSAGE = "An error occurred while executing that command.";

const errorResponses = new Map([
  ["ERR_NO_RESULT", "No results found. Please try a different search term."],
  ["InteractionNotReplied", "It seems I didn't respond in time. Please try again."],
  ["10062", null],
]);

const diagnosticCodes = new Set([
  "50001",
  "50007",
  "50013",
  "50035",
  "TokenInvalid",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EACCES",
  "ECONNRESET",
  "ENOENT",
  "ETIMEDOUT",
  "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
]);

export class CommandError extends Error {
  constructor(message, reason = "COMMAND_ERROR", options) {
    super(message, options);
    this.reason = reason;
  }
}

export function buildError(error) {
  if (error instanceof CommandError) {
    return { code: "COMMAND_ERROR", message: error.message };
  }

  const rawCode = error?.code;
  const code = typeof rawCode === "number" ? String(rawCode) : rawCode;
  if (errorResponses.has(code)) {
    return { code, message: errorResponses.get(code) };
  }

  return {
    code: diagnosticCodes.has(code) ? code : "UNEXPECTED_ERROR",
    message: DEFAULT_MESSAGE,
  };
}
