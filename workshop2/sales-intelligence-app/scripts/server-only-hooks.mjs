/**
 * ESM hook implementation that returns an empty module for `server-only`.
 * Registered by server-only-loader.mjs via module.register().
 */

export function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { shortCircuit: true, url: "data:text/javascript,export+%7B%7D" };
  }
  return nextResolve(specifier, context);
}

export function load(url, context, nextLoad) {
  if (url === "data:text/javascript,export+%7B%7D") {
    return { shortCircuit: true, format: "module", source: "" };
  }
  return nextLoad(url, context);
}
