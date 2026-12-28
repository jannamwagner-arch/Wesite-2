import type { Store } from "../lib/types.mts";

export function memoryStore() {
  const data = new Map<string, ArrayBuffer | string>();
  const store: Store = {
    async get(key: string, { type }: { type: string }): Promise<any> {
      const value = data.get(key);
      if (value === undefined) return null;
      return type === "json" ? JSON.parse(value as string) : value;
    },
    async set(key, value, options) {
      if (options?.onlyIfNew && data.has(key)) return { modified: false };
      data.set(key, value);
      return { modified: true };
    },
    async setJSON(key, value) { data.set(key, JSON.stringify(value)); },
    async list({ prefix }) { return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    async delete(key) { data.delete(key); },
  };
  return { store, data };
}
