// Shared types for DuoPlanner. Only read by the type checker (`npm run typecheck`);
// the browser never loads this file, so there is still no build step.

export type Tur = "ani" | "plan";
export type Kategori = "Film" | "Dizi" | "Kitap" | "Şehir" | "Etkinlik";
export type SortKey = "son" | "tarih_yeni" | "tarih_eski" | "az" | "za";

export interface TypeSpec {
  label: string;
  plural: string;
  dateLabel: string;
  dateRequired: boolean;
}

export interface FieldSpec {
  key: string;
  label: string;
  type: "text" | "number";
  min?: number;
  max: number;
}

export interface CategorySpec {
  icon: string;
  fields: readonly FieldSpec[];
}

/** A record as the UI sees it, after normalizeEntry(). */
export interface Entry {
  id: string;
  tur: Tur;
  kategori: Kategori;
  baslik: string;
  notlar: string;
  /** ISO date (yyyy-mm-dd) or "" */
  tarih: string;
  puan: number | null;
  /** Category-specific fields (FieldSpec.key -> value) */
  extra: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

/** Raw form values before validation. */
export interface EntryInput {
  tur: string | null;
  kategori: string | null;
  baslik?: string | null;
  notlar?: string | null;
  tarih?: string | null;
  puan?: number | string | null;
  extra?: Record<string, unknown>;
}

/** A validated record, ready to be written to a store. */
export interface EntryValue {
  tur: Tur;
  kategori: Kategori;
  baslik: string;
  notlar: string;
  tarih: string;
  puan: number | null;
  [field: string]: string | number | null;
}

export type ValidationResult =
  | { ok: true; errors: Record<string, string>; value: EntryValue }
  | { ok: false; errors: Record<string, string>; value?: undefined };

export interface FilterOptions {
  tur?: Tur;
  kategori?: Kategori | "Tümü";
  query?: string;
  sort?: SortKey;
}

export interface Summary {
  memories: number;
  plans: number;
  nextPlan: Entry | null;
}

export interface User {
  uid: string;
  name: string;
}

export type Unsubscribe = () => void;

/** What the UI needs from a data source; FirebaseStore and LocalStore implement it. */
export interface Store {
  readonly kind: "firebase" | "demo";
  onAuthChange(cb: (user: User | null) => void): Unsubscribe;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  subscribe(cb: (entries: Entry[]) => void, onError?: (err: Error) => void): Unsubscribe;
  add(value: EntryValue): Promise<string>;
  update(id: string, value: EntryValue): Promise<void>;
  remove(id: string): Promise<void>;
  reset?(): void;
}

/** Minimal Storage subset used by LocalStore (localStorage, or a fake in tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
