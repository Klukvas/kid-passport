export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** One cache file holds one serialised blob. */
export interface CacheDatabase {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
}

export interface DatabaseDriver {
  /** Null when the database cannot be encrypted: nothing may be written to disk then. */
  open(name: string, keyHex: string): Promise<CacheDatabase | null>;
  /** Closes and deletes; a missing database is not an error. */
  remove(name: string): Promise<void>;
  /** Names of the database files that exist. */
  list(): Promise<string[]>;
}
