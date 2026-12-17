export type Kind = 'Ticket' | 'Complaint' | 'Service request';
export type Priority = 'Low' | 'Normal' | 'High' | 'Urgent';
export type Status = 'Open' | 'In progress' | 'Waiting on customer' | 'Resolved' | 'Closed';

export const KINDS: Kind[] = ['Ticket', 'Complaint', 'Service request'];
export const PRIORITIES: Priority[] = ['Low', 'Normal', 'High', 'Urgent'];
/** Hours allowed to resolve a ticket, by priority. Complaints are capped at 24 hours. */
export const SLA_HOURS: Record<Priority, number> = { Urgent: 4, High: 8, Normal: 24, Low: 72 };
export const COMPLAINT_CAP_HOURS = 24;

export interface Customer {
  id: string;
  name: string;
  email: string;
  company: string;
}

export interface Comment {
  id: string;
  by: string;
  at: string;
  text: string;
  /** Internal notes are for staff only and are never shown to the customer. */
  internal: boolean;
}

export interface Ticket {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  subject: string;
  description: string;
  kind: Kind;
  priority: Priority;
  status: Status;
  assignee: string;
  createdAt: string;
  dueAt: string;
  resolvedAt?: string;
  resolution?: string;
  reopened: number;
  comments: Comment[];
}

export interface Db {
  customers: Customer[];
  tickets: Ticket[];
  seq: number;
}
export type View = 'overview' | 'tickets' | 'customers';
