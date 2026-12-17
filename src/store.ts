import { useSyncExternalStore } from 'react';
import { publish, type SupportShare } from './lib/kmeSuite';
import { setLiveIds } from './ids';
import { liveMode, supabase } from './lib/supabase';
import { fetchAll, persist, type Client, type Profile } from './remote';
import { getUser } from './session';
import type { Result } from './support';
import { emptyDb, sampleDb } from './seed';
import type { Db } from './types';

const KEY = 'kme-support:v1';
const listeners = new Set<() => void>();
let cache: Db | null = null;

function load(): Db {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? { ...emptyDb(), ...(JSON.parse(raw) as Db) } : emptyDb();
  } catch {
    cache = emptyDb();
  }
  return cache;
}

function commit(db: Db): void {
  cache = db;
  if (liveMode) {
    listeners.forEach((l) => l());
    shareWithSuite(db);
    return;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* storage full or blocked: keep working in memory */
  }
  listeners.forEach((l) => l());
  shareWithSuite(db);
}

/** Publishes ticket status and deadlines so KME BI (and other KME apps) can use them. Internal notes are never shared. */
export function shareWithSuite(db: Db = load()): void {
  const share: SupportShare = {
    tickets: db.tickets.map((t) => ({
      id: t.id, number: t.number, customer: t.customerName, kind: t.kind, priority: t.priority, status: t.status, createdAt: t.createdAt, dueAt: t.dueAt, resolvedAt: t.resolvedAt,
    })),
  };
  publish('support', share, 'KME Support');
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      l();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
};

// ---- Live mode (Supabase) ----
let staff: Profile[] = [];
let syncError: string | null = null;
let queue: Promise<void> = Promise.resolve();
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
const client = supabase as unknown as Client | null;

async function refresh(): Promise<void> {
  if (!client) return;
  try {
    const r = await fetchAll(client);
    staff = r.staff;
    cache = r.db;
    listeners.forEach((l) => l());
    shareWithSuite(r.db);
  } catch (e) {
    syncError = e instanceof Error ? e.message : 'Could not load data';
    listeners.forEach((l) => l());
  }
}

/** Start loading from the server once someone is signed in, and keep the data fresh while the app is open. */
export function startLive(): () => void {
  if (!supabase || !client) return () => {};
  setLiveIds(true);
  void refresh();
  const soon = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void refresh(), 400);
  };
  const channel = supabase.channel('support-changes');
  for (const table of ['support_customers', 'support_tickets', 'support_comments']) channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon);
  channel.subscribe();
  return () => void supabase?.removeChannel(channel);
}

function saveRemote(prev: Db, next: Db): void {
  if (!client) return;
  syncError = null;
  queue = queue.then(async () => {
    try {
      await persist(client, prev, next, staff);
    } catch (e) {
      syncError = e instanceof Error ? e.message : 'Could not save';
    }
    await refresh(); // success: pick up server-assigned fields; failure: roll back to what the server holds
  });
}

export const useSyncError = (): string | null => useSyncExternalStore(subscribe, () => syncError);
export const staffNames = (): string[] => (liveMode ? staff.map((p) => p.name) : []);
let staffSnapshot = '';
export const useStaffNames = (fallback: string[]): string[] => {
  const key = useSyncExternalStore(subscribe, () => (liveMode ? (staffSnapshot = staff.map((p) => p.name).join('\u0000')) : ''));
  return liveMode ? (key ? key.split('\u0000') : []) : fallback;
};

export const useDb = (): Db => useSyncExternalStore(subscribe, load);
export const actor = () => getUser()?.name ?? 'Unknown user';

/** Runs a pure rule against the current data and saves the result. Returns an error message or null. */
export function run(fn: (db: Db, by: string) => Result): string | null {
  const r = fn(load(), actor());
  if (!r.ok) return r.error;
  const prev = load();
  commit(r.db);
  if (liveMode) saveRemote(prev, r.db);
  return null;
}

export const loadSample = () => {
  if (!liveMode) commit(sampleDb());
};
export const clearAll = () => {
  if (!liveMode) commit(emptyDb());
};
