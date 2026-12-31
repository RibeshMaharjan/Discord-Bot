import { AsyncLocalStorage } from "node:async_hooks";

const requestContext = new AsyncLocalStorage();

export function runWithRequestContext(context, callback) {
  return requestContext.run({ ...getRequestContext(), ...context }, callback);
}

export function getRequestContext() {
  return requestContext.getStore();
}

export function getRequestSignal() {
  return getRequestContext()?.signal;
}

export function getRequestDeadline() {
  return getRequestContext()?.deadline ?? Infinity;
}
