import {
  createStore,
  delMany as delMany1,
  getMany as getMany1,
  keys,
  promisifyRequest,
  setMany as setMany1,
  set as set1,
  update as update1,
  type UseStore,
} from "idb-keyval";
import { reject } from "./validation.js";

// The records (the keys that are arrays: ["team", 1], ["player-game", ...])
// this page has read or written, so reading one again doesn't go to
// IndexedDB. Like IndexedDB, each read gets its own copy. A write that goes
// around set/update/setMany/delMany calls forget(), and other tabs hear of
// each write on a BroadcastChannel.
let cache = new Map<string, unknown>();
// Counts writes, so a read that a write overtook doesn't cache what it read.
let writes = 0;
let channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("db");
if (channel) channel.onmessage = (e) => drop(e.data);

let cacheKey = (key: IDBValidKey) => (Array.isArray(key) ? JSON.stringify(key) : undefined);

// Drops `keys` (their cache keys) from the cache, or everything.
function drop(keys: string[] | null) {
  writes++;
  if (keys) for (let k of keys) cache.delete(k);
  else cache.clear();
}

// After a write the cache didn't see, here and in the other tabs.
export function forget() {
  drop(null);
  channel?.postMessage(null);
}

function cacheWrites(entries: [IDBValidKey, unknown][]) {
  writes++;
  let keys: string[] = [];
  for (let [key, value] of entries) {
    let k = cacheKey(key);
    if (k === undefined) continue;
    keys.push(k);
    if (value === undefined) cache.delete(k);
    else cache.set(k, structuredClone(value));
  }
  if (keys.length) channel?.postMessage(keys);
}

function uncache(keys: IDBValidKey[]) {
  let ks = keys.map(cacheKey).filter((x) => x !== undefined);
  if (ks.length) {
    drop(ks);
    channel?.postMessage(ks);
  }
}

async function getMany<T = any>(keys: IDBValidKey[]): Promise<T[]> {
  let ks = keys.map(cacheKey);
  let hits = ks.map((k) =>
    k !== undefined && cache.has(k) ? { v: structuredClone(cache.get(k)) } : undefined,
  );
  let missing = keys.filter((_, i) => !hits[i]);
  if (!missing.length) return hits.map((x) => x!.v as T);
  let before = writes;
  let read = await getMany1<T>(missing);
  let fresh = writes === before;
  let m = 0;
  return keys.map((_, i) => {
    let hit = hits[i];
    if (hit) return hit.v as T;
    let value = read[m++];
    let k = ks[i];
    if (fresh && k !== undefined) cache.set(k, structuredClone(value));
    return value;
  });
}

const get: DBGet = async (key: IDBValidKey) => (await getMany([key]))[0];

async function setMany(entries: [IDBValidKey, any][]) {
  cacheWrites(entries);
  try {
    await setMany1(entries);
  } catch (e) {
    uncache(entries.map((x) => x[0]));
    throw e;
  }
}

async function delMany(keys: IDBValidKey[]) {
  uncache(keys);
  await delMany1(keys);
}

// A key as "updated" queues it: an array as JSON, anything but a string or
// number as a string.
function updatedKey(key: IDBValidKey): string | number {
  if (Array.isArray(key)) return JSON.stringify(key);
  if (typeof key !== "string" && typeof key !== "number") return key.toString();
  return key;
}

// In a page, something new to sync (app/sync.ts).
function changed() {
  if (typeof document !== "undefined") document.dispatchEvent(new Event("db:changed"));
}

const _updated = async (key: IDBValidKey) => {
  await update1("updated", (val?: Updated) => (val || new Set()).add(updatedKey(key)));
  changed();
};

// Writes the records and queues the keys of those with a `_rev` to sync, all
// in one transaction.
async function setAll(entries: [IDBValidKey, any][]) {
  if (!entries.length) return;
  cacheWrites(entries);
  try {
    await open("readwrite", async (s) => {
      let updated = (await promisifyRequest<Updated | undefined>(s.get("updated"))) ?? new Set();
      for (let [key, value] of entries) {
        s.put(value, key);
        if ("_rev" in value) updated.add(updatedKey(key));
      }
      s.put(updated, "updated");
      await promisifyRequest(s.transaction);
    });
  } catch (e) {
    uncache(entries.map((x) => x[0]));
    throw e;
  }
  changed();
}

function set<K extends keyof DBAccessors>(
  key: K,
  value: DBAccessors[K],
  sync?: boolean,
): Promise<void>;
function set<T>(key: string | any[], value: T, sync?: boolean): Promise<void>;
async function set(key: string | any[], value: any, sync = true) {
  if (sync && "_rev" in value) return setAll([[key, value]]);
  cacheWrites([[key, value]]);
  try {
    await set1(key, value);
  } catch (e) {
    uncache([key]);
    throw e;
  }
}

function update<K extends keyof DBAccessors>(
  key: K,
  f: (val: DBAccessors[K]) => DBAccessors[K],
  options?: { sync: boolean },
): Promise<void>;
function update<T>(key: string, f: (val: T) => T, options?: { sync: boolean }): Promise<void>;
async function update(key: string, f: (v: any) => any, options = { sync: true }) {
  uncache([key]);
  await update1(key, f);
  uncache([key]);
  if (options.sync) {
    let o: any = await get(key);
    if (o && "_rev" in o) {
      await _updated(key);
    } else {
      reject(`Revision number not found for "${key}".`);
    }
  }
}

// idb-keyval's own default database and store.
let store: UseStore | undefined;

// Runs `callback` in one transaction over the whole store, for reads and
// writes that must not interleave with other writes. Only await requests on
// `store` inside it, or the transaction commits early.
function transaction<T>(
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => T | PromiseLike<T>,
): Promise<T> {
  if (mode === "readonly") return open(mode, callback);
  return open(mode, callback).finally(forget);
}

// The same, but leaves the cache to the caller.
function open<T>(
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => T | PromiseLike<T>,
): Promise<T> {
  store ??= createStore("keyval-store", "keyval");
  return store(mode, callback);
}

export { update, set, setAll, get, getMany, setMany, keys, delMany, transaction, promisifyRequest };

export const themes = ["dark", "light", null] as const;
export type Theme = (typeof themes)[number];

export interface Settings {
  earliestDate?: string;
  lastSyncedId: number;
  // Space uuid -> sync cursor for every shared team we're in. Local-only,
  // like lastSyncedId (which now only covers personal rows).
  spaces?: Record<string, number>;
  lastSynced?: number;
  theme: Theme;
  disableAutoSyncDuringGame?: boolean;
  // Hides each page's help and the Getting started guide.
  hideHelp?: boolean;
}

export interface Revision {
  _rev: number;
}

export interface Version {
  _v: number;
}

// `_v` marks the rows-of-names shape. Older clients turn a record without it
// into rows, so it's still written.
export interface Positions extends Revision, Version {
  positions: string[][];
}

export interface Stat {
  id: number;
  name: string;
  active: boolean;
}

export interface Stats extends Revision {
  stats: Stat[];
}

export interface GameTime {
  start: number;
  end?: number;
}

export type GameStatus = "play" | "paused" | "ended";

export interface Game {
  id: number;
  date: string;
  time?: string;
  home: boolean;
  opponent?: string;
  location?: string;
}

// The frequently-changing slice of a game, synced independently from the team
// record so in-game point/clock updates don't re-sync the whole team.
export interface GameState extends Revision {
  gameId: number;
  status?: GameStatus;
  points: number;
  opponentPoints: number;
  gameTime: GameTime[];
}

export interface PlayerGameTime {
  start?: number;
  end?: number;
  position: string;
}

export interface OnDeckPlayer {
  _: "onDeck";
  targetPosition: number | null;
}

export interface InPlayPlayer {
  _: "inPlay";
  position: number;
}

export interface OutPlayer {
  _: "out";
}

export interface NotPlayingPlayer {
  _: "notPlaying";
}

export type PlayerStatus = OnDeckPlayer | InPlayPlayer | OutPlayer | NotPlayingPlayer;

export interface PlayerGame extends Revision {
  playerId: number;
  gameId: number;
  stats: { statId: number; count: number }[];
  gameTime: PlayerGameTime[];
  status?: PlayerStatus;
}

export interface PlayerGameStatus<T extends PlayerStatus> extends Revision {
  playerId: number;
  gameId: number;
  stats: { statId: number; count: number }[];
  gameTime: PlayerGameTime[];
  status: T;
}

export interface TeamPlayer {
  id: number;
  // A sub is active too, so a client that doesn't know about subs still puts
  // them in a match.
  active: boolean;
  // Fills in for the team: in a match, marked, but not in the player count.
  sub?: boolean;
  name: string;
  number?: number;
}

export type TeamPlayerStatus = "active" | "inactive" | "sub";

// A personal team's id is a per-user integer. A shared team's id is its
// space uuid, so its keys can never collide with another coach's teams.
export type TeamId = number | string;

export interface Team extends Revision, Positions {
  id: TeamId;
  name: string;
  active: boolean;
  year: string;
  players: TeamPlayer[];
  games: Game[];
  basketballMode?: boolean;
  scheduleFileId?: string;
  staleAfterMinutes?: number;
}

export interface TeamSingle {
  id: TeamId;
  active: boolean;
  name: string;
  year: string;
}

export interface Teams extends Revision {
  // Personal teams only. Shared teams are found through `Settings.spaces`.
  teams: TeamSingle[];
  // Ids of personal teams that were moved into a shared team. Never reuse
  // one: the server still holds the old team's rows under it.
  retiredIds?: number[];
}

export type Updated = Set<IDBValidKey>;

interface DBAccessors {
  updated: Updated;
  settings: Settings;
  teams: Teams;
}

interface DBGet {
  (key: "updated"): Promise<Updated | undefined>;
  (key: "settings"): Promise<Settings | undefined>;
  (key: "teams"): Promise<Teams | undefined>;
  <T>(key: string | any[]): Promise<T | undefined>;
}
