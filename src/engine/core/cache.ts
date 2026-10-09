// Every derived-data cache in the engine registers here, so one call invalidates them all.
// Anything that mutates the League (the store's act/runAsync, advance) must call invalidateCaches().
const clearers = new Map<string, () => void>();

export function registerCache(name: string, clear: () => void) {
  clearers.set(name, clear);
}

export function invalidateCaches() {
  for (const clear of clearers.values()) clear();
}

export function registeredCaches(): string[] {
  return [...clearers.keys()];
}
