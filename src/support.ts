import { makeId } from './ids';
import { COMPLAINT_CAP_HOURS, SLA_HOURS, type Comment, type Customer, type Db, type Kind, type Priority, type Status, type Ticket } from './types';

/** Pure support rules. Every function returns a new Db or an error message; nothing here touches storage. */
export type Result = { ok: true; db: Db } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });
const pad = (n: number) => String(n).padStart(4, '0');
const HOUR = 3_600_000;

export function slaHours(kind: Kind, priority: Priority): number {
  const h = SLA_HOURS[priority];
  return kind === 'Complaint' ? Math.min(h, COMPLAINT_CAP_HOURS) : h;
}
export const dueFrom = (kind: Kind, priority: Priority, from: Date): string => new Date(from.getTime() + slaHours(kind, priority) * HOUR).toISOString();

const isOpen = (t: Ticket) => t.status !== 'Resolved' && t.status !== 'Closed';
const patch = (db: Db, id: string, fn: (t: Ticket) => Ticket): Db => ({ ...db, tickets: db.tickets.map((t) => (t.id === id ? fn(t) : t)) });
const find = (db: Db, id: string) => db.tickets.find((t) => t.id === id);

// ---- Customers ----
export type CustomerInput = Omit<Customer, 'id'>;
export function addCustomer(db: Db, i: CustomerInput): Result {
  if (!i.name.trim()) return fail('Customer name is required.');
  if (i.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.email.trim())) return fail('That email address does not look right.');
  if (db.customers.some((c) => c.name.trim().toLowerCase() === i.name.trim().toLowerCase() && c.email.trim().toLowerCase() === i.email.trim().toLowerCase()))
    return fail('That customer already exists.');
  const seq = db.seq + 1;
  return { ok: true, db: { ...db, seq, customers: [...db.customers, { id: makeId('CUS', seq), name: i.name.trim(), email: i.email.trim(), company: i.company.trim() }] } };
}

// ---- Tickets ----
export interface TicketInput {
  customerId: string;
  subject: string;
  description: string;
  kind: Kind;
  priority: Priority;
}
export function createTicket(db: Db, i: TicketInput, by: string, now = new Date()): Result {
  const c = db.customers.find((x) => x.id === i.customerId);
  if (!c) return fail('Choose a customer.');
  if (!i.subject.trim()) return fail('Give the request a short subject.');
  if (!i.description.trim()) return fail('Describe the problem so the team can act on it.');
  const seq = db.seq + 1;
  const t: Ticket = {
    id: makeId('TKT', seq), number: `TKT-${pad(seq)}`, customerId: c.id, customerName: c.name, subject: i.subject.trim(), description: i.description.trim(),
    kind: i.kind, priority: i.priority, status: 'Open', assignee: '', createdAt: now.toISOString(), dueAt: dueFrom(i.kind, i.priority, now), reopened: 0, comments: [],
  };
  return { ok: true, db: { ...db, seq, tickets: [t, ...db.tickets] } };
}

export function assign(db: Db, id: string, assignee: string): Result {
  const t = find(db, id);
  if (!t) return fail('Ticket not found.');
  if (t.status === 'Closed') return fail('A closed ticket cannot be reassigned.');
  return { ok: true, db: patch(db, id, (x) => ({ ...x, assignee: assignee.trim() })) };
}

export function setPriority(db: Db, id: string, priority: Priority): Result {
  const t = find(db, id);
  if (!t) return fail('Ticket not found.');
  if (!isOpen(t)) return fail('Only an open ticket can change priority.');
  // The clock restarts from when the ticket was raised, so changing priority cannot hide a breach.
  return { ok: true, db: patch(db, id, (x) => ({ ...x, priority, dueAt: dueFrom(x.kind, priority, new Date(x.createdAt)) })) };
}

const NEXT: Record<Status, Status[]> = {
  Open: ['In progress'],
  'In progress': ['Waiting on customer', 'Resolved'],
  'Waiting on customer': ['In progress'],
  Resolved: ['Closed', 'In progress'],
  Closed: [],
};
export const nextStatuses = (s: Status): Status[] => NEXT[s];

export function changeStatus(db: Db, id: string, to: Status, by: string, resolution = '', now = new Date()): Result {
  const t = find(db, id);
  if (!t) return fail('Ticket not found.');
  if (!NEXT[t.status].includes(to)) return fail(`A ${t.status.toLowerCase()} ticket cannot move to ${to.toLowerCase()}.`);
  if (to === 'In progress' && t.status === 'Open' && !t.assignee) return fail('Assign the ticket to someone before starting work.');
  if (to === 'Resolved' && !resolution.trim()) return fail('Write what was done to resolve it.');
  const reopen = t.status === 'Resolved' && to === 'In progress';
  const sys: Comment = { id: makeId(`${id}-c`, t.comments.length + 1), by, at: now.toISOString(), text: reopen ? 'Reopened' : `Moved to ${to}`, internal: true };
  return {
    ok: true,
    db: patch(db, id, (x) => ({
      ...x,
      status: to,
      comments: [...x.comments, sys],
      ...(to === 'Resolved' ? { resolvedAt: now.toISOString(), resolution: resolution.trim() } : {}),
      ...(reopen ? { resolvedAt: undefined, reopened: x.reopened + 1, dueAt: dueFrom(x.kind, x.priority, now) } : {}),
    })),
  };
}

export function addComment(db: Db, id: string, text: string, internal: boolean, by: string, now = new Date()): Result {
  const t = find(db, id);
  if (!t) return fail('Ticket not found.');
  if (t.status === 'Closed') return fail('A closed ticket cannot take new comments.');
  if (!text.trim()) return fail('Write something first.');
  const c: Comment = { id: makeId(`${id}-c`, t.comments.length + 1), by, at: now.toISOString(), text: text.trim(), internal };
  return { ok: true, db: patch(db, id, (x) => ({ ...x, comments: [...x.comments, c] })) };
}

// ---- Measures ----
export function isBreached(t: Ticket, now = new Date()): boolean {
  if (t.resolvedAt) return new Date(t.resolvedAt) > new Date(t.dueAt);
  return isOpen(t) && now > new Date(t.dueAt);
}
export const hoursLeft = (t: Ticket, now = new Date()) => (new Date(t.dueAt).getTime() - now.getTime()) / HOUR;

export function totals(db: Db, now = new Date()) {
  const open = db.tickets.filter(isOpen);
  const done = db.tickets.filter((t) => t.resolvedAt);
  const avg = done.length ? done.reduce((s, t) => s + (new Date(t.resolvedAt!).getTime() - new Date(t.createdAt).getTime()) / HOUR, 0) / done.length : 0;
  const withinSla = done.filter((t) => !isBreached(t, now)).length;
  return {
    open: open.length,
    unassigned: open.filter((t) => !t.assignee).length,
    overdue: open.filter((t) => isBreached(t, now)).length,
    openComplaints: open.filter((t) => t.kind === 'Complaint').length,
    resolved: done.length,
    avgResolutionHours: avg,
    slaMetPct: done.length ? Math.round((withinSla / done.length) * 100) : 100,
  };
}
