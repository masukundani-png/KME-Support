import { describe, expect, it } from 'vitest';
import { addComment, addCustomer, assign, changeStatus, createTicket, isBreached, setPriority, slaHours, totals, type Result, type TicketInput } from '../src/support';
import { emptyDb } from '../src/seed';
import type { Db } from '../src/types';

const ok = (r: Result): Db => {
  if (!r.ok) throw new Error(r.error);
  return r.db;
};
const t0 = new Date('2026-01-05T08:00:00Z');
const hours = (h: number) => new Date(t0.getTime() + h * 3_600_000);
const withCustomer = () => ok(addCustomer(emptyDb(), { name: 'Thabo', email: 't@x.co.za', company: 'X' }));
const input = (o: Partial<TicketInput> = {}): TicketInput => ({ customerId: 'CUS-1', subject: 'Broken', description: 'It is broken', kind: 'Ticket', priority: 'Normal', ...o });
const withTicket = (o: Partial<TicketInput> = {}) => ok(createTicket(withCustomer(), input(o), 'Agent', t0));

describe('customers', () => {
  it('validates and rejects duplicates', () => {
    const db = withCustomer();
    expect(addCustomer(db, { name: ' ', email: '', company: '' })).toMatchObject({ ok: false });
    expect(addCustomer(db, { name: 'A', email: 'bad', company: '' })).toMatchObject({ ok: false });
    expect(addCustomer(db, { name: 'thabo', email: 'T@x.co.za', company: '' })).toMatchObject({ ok: false });
  });
});

describe('creating tickets and SLA', () => {
  it('needs customer, subject and description', () => {
    const db = withCustomer();
    expect(createTicket(db, input({ customerId: 'nope' }), 'A')).toMatchObject({ ok: false });
    expect(createTicket(db, input({ subject: ' ' }), 'A')).toMatchObject({ ok: false });
    expect(createTicket(db, input({ description: '' }), 'A')).toMatchObject({ ok: false });
  });
  it('sets the deadline by priority', () => {
    expect(withTicket({ priority: 'Urgent' }).tickets[0].dueAt).toBe(hours(4).toISOString());
    expect(withTicket({ priority: 'Low' }).tickets[0].dueAt).toBe(hours(72).toISOString());
  });
  it('caps complaints at 24 hours', () => {
    expect(slaHours('Complaint', 'Low')).toBe(24);
    expect(slaHours('Complaint', 'Urgent')).toBe(4);
    expect(slaHours('Service request', 'Low')).toBe(72);
  });
  it('changing priority keeps the clock from creation', () => {
    const db = ok(setPriority(withTicket(), 'TKT-2', 'Urgent'));
    expect(db.tickets[0].dueAt).toBe(hours(4).toISOString());
  });
});

describe('workflow', () => {
  it('needs an assignee before work starts', () => {
    const db = withTicket();
    expect(changeStatus(db, 'TKT-2', 'In progress', 'A', '', t0)).toMatchObject({ ok: false });
    const started = ok(changeStatus(ok(assign(db, 'TKT-2', 'Sipho')), 'TKT-2', 'In progress', 'A', '', t0));
    expect(started.tickets[0].status).toBe('In progress');
  });
  it('blocks skipping steps', () => {
    const db = ok(assign(withTicket(), 'TKT-2', 'Sipho'));
    expect(changeStatus(db, 'TKT-2', 'Resolved', 'A', 'done', t0)).toMatchObject({ ok: false });
    expect(changeStatus(db, 'TKT-2', 'Closed', 'A', '', t0)).toMatchObject({ ok: false });
  });
  const inProgress = () => ok(changeStatus(ok(assign(withTicket(), 'TKT-2', 'S')), 'TKT-2', 'In progress', 'A', '', t0));
  it('resolving needs a note', () => {
    expect(changeStatus(inProgress(), 'TKT-2', 'Resolved', 'A', ' ', t0)).toMatchObject({ ok: false });
    const r = ok(changeStatus(inProgress(), 'TKT-2', 'Resolved', 'A', 'Fixed it', hours(5)));
    expect(r.tickets[0]).toMatchObject({ status: 'Resolved', resolution: 'Fixed it' });
  });
  it('reopening restarts the clock and counts', () => {
    let db = ok(changeStatus(inProgress(), 'TKT-2', 'Resolved', 'A', 'Fixed', hours(5)));
    db = ok(changeStatus(db, 'TKT-2', 'In progress', 'A', '', hours(30)));
    expect(db.tickets[0]).toMatchObject({ status: 'In progress', reopened: 1, resolvedAt: undefined });
    expect(db.tickets[0].dueAt).toBe(hours(54).toISOString());
  });
  it('closed tickets are final', () => {
    let db = ok(changeStatus(inProgress(), 'TKT-2', 'Resolved', 'A', 'Fixed', hours(1)));
    db = ok(changeStatus(db, 'TKT-2', 'Closed', 'A', '', hours(2)));
    expect(changeStatus(db, 'TKT-2', 'In progress', 'A', '', hours(3))).toMatchObject({ ok: false });
    expect(addComment(db, 'TKT-2', 'hi', false, 'A')).toMatchObject({ ok: false });
    expect(assign(db, 'TKT-2', 'X')).toMatchObject({ ok: false });
  });
  it('comments need text and record visibility', () => {
    const db = withTicket();
    expect(addComment(db, 'TKT-2', ' ', false, 'A')).toMatchObject({ ok: false });
    expect(ok(addComment(db, 'TKT-2', 'Note', true, 'A')).tickets[0].comments[0].internal).toBe(true);
  });
});

describe('measures', () => {
  it('detects breaches', () => {
    const t = withTicket({ priority: 'Urgent' }).tickets[0];
    expect(isBreached(t, hours(3))).toBe(false);
    expect(isBreached(t, hours(5))).toBe(true);
    expect(isBreached({ ...t, status: 'Resolved', resolvedAt: hours(6).toISOString() }, hours(7))).toBe(true);
    expect(isBreached({ ...t, status: 'Resolved', resolvedAt: hours(2).toISOString() }, hours(7))).toBe(false);
  });
  it('totals', () => {
    let db = ok(createTicket(withTicket({ priority: 'Urgent' }), input({ kind: 'Complaint' }), 'A', t0));
    db = ok(assign(db, 'TKT-2', 'S'));
    db = ok(changeStatus(db, 'TKT-2', 'In progress', 'A', '', t0));
    db = ok(changeStatus(db, 'TKT-2', 'Resolved', 'A', 'ok', hours(2)));
    const t = totals(db, hours(30));
    expect(t).toMatchObject({ open: 1, unassigned: 1, overdue: 1, openComplaints: 1, resolved: 1, slaMetPct: 100 });
    expect(t.avgResolutionHours).toBe(2);
  });
});
