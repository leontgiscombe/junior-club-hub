// Something kept in this server's memory, one copy for all of it. Next bundles
// pages and API routes apart, each with its own copy of a module, so a plain
// `const kept = new Map()` cleared when a route saves is still full of the old
// answers on the pages. Server only.
const store = globalThis as unknown as Record<symbol, Map<string, unknown> | undefined>;

/** The one Map called `name`, made the first time it's asked for. */
export function sharedMap<T>(name: string): Map<string, T> {
  return (store[Symbol.for(`hub:${name}`)] ??= new Map()) as Map<string, T>;
}
