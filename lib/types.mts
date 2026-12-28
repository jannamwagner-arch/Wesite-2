export type PhotoType = "image/jpeg" | "image/png" | "image/webp";
export interface Photo { type: PhotoType; data: string }

export interface Result {
  name: string;
  confidence: "high" | "medium" | "low";
  confidence_reason: string;
  price_low: number | null;
  price_high: number | null;
  price_basis: "sold" | "asking" | "mixed" | "estimate" | "none";
  price_reason: string;
  about: string;
  facts: { label: string; value: string }[];
  check_next: string[];
  /** Lots only: pieces that may be worth more sold alone. */
  pull_first?: string[];
  sources: { title: string; url: string; note: string }[];
}

/** What the seller knows about a group of pieces sold together. Any of it may be blank. */
export interface Lot { weight: string; pieces: string; brands: string; condition: string }

export interface Post {
  platform: string;
  title: string;
  price: number | null;
  description: string;
  facts: { label: string; value: string }[];
  hashtags: string[];
  fill_in: string[];
}

export interface Lookup {
  id: string;
  createdAt: number;
  updatedAt: number;
  attempt: number;
  status: "queued" | "searching" | "done" | "error";
  description: string;
  lot?: Lot;
  details: string[];
  photoTypes: PhotoType[];
  thumb: string | null;
  result: Result | null;
  error: string | null;
  cost: number | null;
  /** Set only to compare AI models. Otherwise the app's usual one is used. */
  model?: string;
}

export interface LookupInput { photos: Photo[]; description: string; details: string[]; lot?: Lot }

/** Swappable so tests and the local preview never call the paid service. */
export interface Ai {
  lookUpItem(input: LookupInput): Promise<{ result: Result; cost: number | null }>;
  writePost(input: LookupInput & { result: Result; platform: string; request: string }): Promise<Post>;
}

/** The slice of a Netlify Blobs store this app uses. */
export interface Store {
  get(key: string, options: { type: "json" }): Promise<any>;
  get(key: string, options: { type: "arrayBuffer" }): Promise<ArrayBuffer | null>;
  set(key: string, value: ArrayBuffer | string, options?: { onlyIfNew?: boolean }): Promise<{ modified: boolean }>;
  setJSON(key: string, value: unknown): Promise<unknown>;
  list(options: { prefix: string }): Promise<{ blobs: { key: string }[] }>;
  delete(key: string): Promise<unknown>;
}

/** An error whose message is safe and useful to show in the app. */
export class FriendlyError extends Error {}
