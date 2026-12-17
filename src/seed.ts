import { dueFrom } from './support';
import type { Db, Kind, Priority, Status, Ticket } from './types';

export const emptyDb = (): Db => ({ customers: [], tickets: [], seq: 0 });
const ago = (h: number, now: Date) => new Date(now.getTime() - h * 3_600_000);

/** A small, realistic sample so the app can be explored straight away. */
export function sampleDb(now = new Date()): Db {
  const customers = [
    { id: 'CUS-1', name: 'Thabo Nkosi', email: 'thabo@nkosilogistics.co.za', company: 'Nkosi Logistics' },
    { id: 'CUS-2', name: 'Priya Naidoo', email: 'priya@brightpath.co.za', company: 'BrightPath Schools' },
    { id: 'CUS-3', name: 'Marius Botha', email: 'marius@bothafarms.co.za', company: 'Botha Farms' },
  ];
  const t = (n: number, c: number, subject: string, description: string, kind: Kind, priority: Priority, status: Status, assignee: string, hoursAgo: number, extra: Partial<Ticket> = {}): Ticket => {
    const created = ago(hoursAgo, now);
    return {
      id: `TKT-${n}`, number: `TKT-${String(n).padStart(4, '0')}`, customerId: customers[c].id, customerName: customers[c].name, subject, description, kind, priority, status,
      assignee, createdAt: created.toISOString(), dueAt: dueFrom(kind, priority, created), reopened: 0, comments: [], ...extra,
    };
  };
  const tickets = [
    t(7, 0, 'Invoice shows the wrong VAT number', 'The March invoice has an old VAT number. We cannot claim it back.', 'Complaint', 'High', 'In progress', 'Sipho Manager', 3),
    t(6, 1, 'Add two extra users to our account', 'Please add the new bursar and the deputy head.', 'Service request', 'Normal', 'Open', '', 2),
    t(5, 2, 'Cannot export the monthly report', 'The export button spins and nothing downloads.', 'Ticket', 'Urgent', 'Open', 'Naledi Owner', 6),
    t(4, 0, 'Delivery note missing from last order', 'Order arrived without its delivery note.', 'Ticket', 'Low', 'Resolved', 'Sipho Manager', 30, {
      resolvedAt: ago(20, now).toISOString(), resolution: 'Emailed a copy of the delivery note and updated the packing checklist.',
    }),
  ];
  return { customers, tickets, seq: 8 };
}
