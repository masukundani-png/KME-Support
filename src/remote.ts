import type { Comment, Customer, Db, Ticket } from './types';

/** Reads and writes Supabase. The pure rules in support.ts decide what is allowed; the database enforces it again. */
export interface Profile {
  id: string;
  name: string;
}

// The slice of the Supabase client used here, so it can be faked in tests.
export interface Query<T = unknown> extends PromiseLike<{ data: T | null; error: { message: string } | null }> {
  select(cols?: string): Query<T>;
  order(col: string, o?: { ascending: boolean }): Query<T>;
  eq(col: string, v: string): Query<T>;
  insert(rows: object | object[]): Query<T>;
  update(row: object): Query<T>;
}
export interface Client {
  from(table: string): Query;
}

const pad = (n: number) => String(n).padStart(4, '0');

interface CustomerRow { id: string; name: string; email: string; company: string }
interface TicketRow {
  id: string; number: number; customer_id: string; subject: string; description: string; kind: Ticket['kind']; priority: Ticket['priority']; status: Ticket['status'];
  assignee: string | null; created_at: string; due_at: string; resolved_at: string | null; resolution: string | null; reopened: number;
}
interface CommentRow { id: string; ticket_id: string; author_id: string | null; body: string; internal: boolean; created_at: string }

export function fromRows(customers: CustomerRow[], tickets: TicketRow[], comments: CommentRow[], profiles: Profile[]): Db {
  const name = (id: string | null) => profiles.find((p) => p.id === id)?.name ?? '';
  const custs: Customer[] = customers.map((c) => ({ id: c.id, name: c.name, email: c.email, company: c.company }));
  return {
    customers: custs,
    seq: 0,
    tickets: tickets.map((t): Ticket => ({
      id: t.id, number: `TKT-${pad(t.number)}`, customerId: t.customer_id, customerName: custs.find((c) => c.id === t.customer_id)?.name ?? '', subject: t.subject,
      description: t.description, kind: t.kind, priority: t.priority, status: t.status, assignee: name(t.assignee), createdAt: t.created_at, dueAt: t.due_at,
      resolvedAt: t.resolved_at ?? undefined, resolution: t.resolution ?? undefined, reopened: t.reopened,
      comments: comments.filter((c) => c.ticket_id === t.id).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c): Comment => ({ id: c.id, by: name(c.author_id) || 'Unknown', at: c.created_at, text: c.body, internal: c.internal })),
    })),
  };
}

export async function fetchAll(c: Client): Promise<{ db: Db; staff: Profile[] }> {
  const get = async <T,>(q: Query<T>): Promise<T> => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []) as T;
  };
  const [customers, tickets, comments, profiles] = await Promise.all([
    get<CustomerRow[]>(c.from('support_customers').select('*').order('created_at', { ascending: true }) as Query<CustomerRow[]>),
    get<TicketRow[]>(c.from('support_tickets').select('*').order('created_at', { ascending: false }) as Query<TicketRow[]>),
    get<CommentRow[]>(c.from('support_comments').select('*') as Query<CommentRow[]>),
    get<Profile[]>(c.from('profiles').select('id,name') as Query<Profile[]>),
  ]);
  return { db: fromRows(customers, tickets, comments, profiles), staff: profiles };
}

/** Works out what changed between two copies of the data and sends only that. Throws with the database's message when it refuses. */
export async function persist(c: Client, prev: Db, next: Db, staff: Profile[]): Promise<void> {
  const send = async (q: Query) => {
    const { error } = await q;
    if (error) throw new Error(error.message);
  };
  const idOf = (name: string) => staff.find((p) => p.name === name)?.id ?? null;

  const oldCustomers = new Set(prev.customers.map((x) => x.id));
  const newCustomers = next.customers.filter((x) => !oldCustomers.has(x.id));
  if (newCustomers.length) await send(c.from('support_customers').insert(newCustomers.map((x) => ({ id: x.id, name: x.name, email: x.email, company: x.company }))));

  const oldTickets = new Map(prev.tickets.map((t) => [t.id, t]));
  for (const t of [...next.tickets].reverse()) {
    const old = oldTickets.get(t.id);
    if (!old) {
      await send(c.from('support_tickets').insert({ id: t.id, customer_id: t.customerId, subject: t.subject, description: t.description, kind: t.kind, priority: t.priority }));
      continue;
    }
    const change: Record<string, unknown> = {};
    if (t.subject !== old.subject) change.subject = t.subject;
    if (t.description !== old.description) change.description = t.description;
    if (t.kind !== old.kind) change.kind = t.kind;
    if (t.priority !== old.priority) change.priority = t.priority;
    if (t.assignee !== old.assignee) change.assignee = idOf(t.assignee);
    if (t.resolution !== old.resolution) change.resolution = t.resolution ?? null;
    if (t.status !== old.status) change.status = t.status;
    if (Object.keys(change).length) await send(c.from('support_tickets').update(change).eq('id', t.id));
  }

  const oldComments = new Set(prev.tickets.flatMap((t) => t.comments.map((x) => x.id)));
  const rows = next.tickets.flatMap((t) => t.comments.filter((x) => !oldComments.has(x.id)).map((x) => ({ id: x.id, ticket_id: t.id, body: x.text, internal: x.internal })));
  if (rows.length) await send(c.from('support_comments').insert(rows));
}
