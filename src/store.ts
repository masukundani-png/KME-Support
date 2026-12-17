import { useSyncExternalStore } from 'react';
import { getUser, publish, type SupportShare } from './lib/kmeSuite';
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

export const useDb = (): Db => useSyncExternalStore(subscribe, load);
export const actor = () => getUser()?.name ?? 'Unknown user';

/** Runs a pure rule against the current data and saves the result. Returns an error message or null. */
export function run(fn: (db: Db, by: string) => Result): string | null {
  const r = fn(load(), actor());
  if (!r.ok) return r.error;
  commit(r.db);
  return null;
}

export const loadSample = () => commit(sampleDb());
export const clearAll = () => commit(emptyDb());
