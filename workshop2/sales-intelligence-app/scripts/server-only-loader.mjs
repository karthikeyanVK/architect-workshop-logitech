/**
 * Node.js --import hook that neutralizes `import "server-only"` guards.
 *
 * Two-pronged approach:
 * 1. ESM hook (via register) intercepts ESM `import "server-only"`.
 * 2. CJS require-cache patch intercepts `require("server-only")` that tsx
 *    produces when compiling TypeScript in CJS mode.
 *
 * Usage:  node --import ./scripts/server-only-loader.mjs ...
 */
import { register, createRequire } from "node:module";
import { pathToFileURL } from "node:url";

// 1. Register ESM loader hook
register("./server-only-hooks.mjs", pathToFileURL("./scripts/"));

// 2. Patch the CJS require cache with an empty module for `server-only`
//    so that tsx-compiled TypeScript (which converts `import "server-only"`
//    to `require("server-only")`) gets an empty no-op module.
const req = createRequire(import.meta.url);
try {
  const resolvedPath = req.resolve("server-only");
  req.cache[resolvedPath] = {
    id: resolvedPath,
    filename: resolvedPath,
    loaded: true,
    exports: {},
    parent: null,
    children: [],
    paths: [],
  };
} catch {
  // server-only not installed at all — nothing to patch
}
