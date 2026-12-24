export function catchAsync(handler, onError) {
  return async function (...args) {
    try {
      return await handler.apply(this, args);
    } catch (error) {
      return onError(error, ...args);
    }
  };
}
