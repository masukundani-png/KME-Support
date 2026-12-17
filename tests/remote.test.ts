import { describe, expect, it } from 'vitest';
import { persist, fromRows, type Client, type Query } from '../src/remote';
import { addComment, addCustomer, createTicket } from '../src/support';
import { emptyDb } from '../src/seed';
import type { Db } from '../src/types';

type Call = { table: string; op: string; arg: unknown; eq?: string };
function fake(calls: Call[], fail?: string): Client {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {};
      let call: Call = { table, op: 'select', arg: undefined };
      const self = q as unknown as Query;
      q.insert = (arg: unknown) => ((call = { table, op: 'insert', arg }), self);
      q.update = (arg: unknown) => ((call = { table, op: 'update', arg }), self);
      q.eq = (_c: string, v: string) => ((call.eq = v), self);
      q.then = (res: (v: unknown) => unknown) => {
        calls.push(call);
        return Promise.resolve(res({ data: null, error: fail ? { message: fail } : null }));
      };
      return self;
    },
  };
}
const staff = [{ id: 'u1', name: 'Naledi Owner' }];
const ok = <T extends { ok: boolean }>(r: T) => (r as unknown as { db: Db }).db;

describe('remote persist', () => {
  it('sends only what changed', async () => {
    const a = emptyDb();
    const b = ok(addCustomer(a, { name: 'Ada', email: 'a@x.co', company: 'X' }));
    const calls: Call[] = [];
    await persist(fake(calls), a, b, staff);
    expect(calls.map((c) => c.table + ':' + c.op)).toEqual(['support_customers:insert']);
  });

  it('inserts a new ticket and its comment but never the server-owned fields', async () => {
    const c0 = ok(addCustomer(emptyDb(), { name: 'Ada', email: 'a@x.co', company: 'X' }));
    const t1 = ok(createTicket(c0, { customerId: c0.customers[0].id, subject: 'S', description: 'D', kind: 'Ticket', priority: 'High' }, 'Naledi Owner'));
    const calls: Call[] = [];
    await persist(fake(calls), c0, t1, staff);
    const row = calls[0].arg as Record<string, unknown>;
    expect(calls[0].table).toBe('support_tickets');
    expect(Object.keys(row).sort()).toEqual(['customer_id', 'description', 'id', 'kind', 'priority', 'subject']);
    const id = t1.tickets[0].id;
    const t2 = ok(addComment(t1, id, 'hello', true, 'Naledi Owner'));
    const calls2: Call[] = [];
    await persist(fake(calls2), t1, t2, staff);
    expect(calls2.map((c) => c.table)).toEqual(['support_comments']);
    expect((calls2[0].arg as { body: string }[])[0].body).toBe('hello');
  });

  it('throws the database message when a write is refused', async () => {
    const a = emptyDb();
    const b = ok(addCustomer(a, { name: 'Ada', email: 'a@x.co', company: 'X' }));
    await expect(persist(fake([], 'row-level security'), a, b, staff)).rejects.toThrow('row-level security');
  });
});

describe('fromRows', () => {
  it('maps rows to the app model', () => {
    const db = fromRows(
      [{ id: 'c', name: 'Ada', email: 'a@x.co', company: 'X' }],
      [{ id: 't', number: 7, customer_id: 'c', subject: 'S', description: 'D', kind: 'Ticket', priority: 'Low', status: 'Open', assignee: 'u1', created_at: '2026-01-01T00:00:00Z', due_at: '2026-01-04T00:00:00Z', resolved_at: null, resolution: null, reopened: 0 }],
      [{ id: 'm', ticket_id: 't', author_id: 'u1', body: 'hi', internal: true, created_at: '2026-01-01T01:00:00Z' }],
      staff,
    );
    expect(db.tickets[0].number).toBe('TKT-0007');
    expect(db.tickets[0].assignee).toBe('Naledi Owner');
    expect(db.tickets[0].customerName).toBe('Ada');
    expect(db.tickets[0].comments[0].by).toBe('Naledi Owner');
  });
});
