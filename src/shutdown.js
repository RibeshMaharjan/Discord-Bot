import { diagnostic, errorLevel } from "./utils/errorHandler.js";
import logger from "./utils/logger.js";

const SHUTDOWN_TIMEOUT_MS = 25_000;

export function createShutdown({
  client, player, stopPlaybackRequests, runtime = process, timeoutMs = SHUTDOWN_TIMEOUT_MS,
}) {
  const active = new Set();
  let completion;
  let playerCleanup;
  let shutdownFailed = false;

  function destroyPlayer() {
    playerCleanup ??= Promise.resolve().then(() => player.destroy());
    return playerCleanup;
  }

  function track(operation, handler) {
    return (...args) => {
      if (completion) return;
      const task = Promise.resolve()
        .then(() => handler(...args))
        .catch((error) => {
          const details = diagnostic(error);
          logger[errorLevel(details.code)]({ operation, ...details }, "Operation failed");
        })
        .finally(() => active.delete(task));
      active.add(task);
      return task;
    };
  }

  async function cleanup(operation, destroy) {
    try {
      await destroy();
    } catch (error) {
      shutdownFailed = true;
      runtime.exitCode = 1;
      logger.fatal({ operation, ...diagnostic(error) }, "Bot shutdown cleanup failed");
    }
  }

  function shutdown() {
    if (completion) return completion;
    const deadline = setTimeout(() => {
      shutdownFailed = true;
      logger.fatal("Bot shutdown timed out.");
      runtime.exit(1);
    }, timeoutMs);
    completion = Promise.resolve().then(async () => {
      await cleanup("Playback cancellation", stopPlaybackRequests);
      await cleanup("Player cleanup", destroyPlayer);
      // Keep Discord available until accepted handlers finish saving and replying.
      await Promise.allSettled(active);
      await cleanup("Discord client cleanup", () => client.destroy());
      clearTimeout(deadline);
      if (!shutdownFailed) logger.info("Bot shutdown complete");
    });
    return completion;
  }

  return { track, shutdown, destroyPlayer, isShuttingDown: () => completion !== undefined };
}
