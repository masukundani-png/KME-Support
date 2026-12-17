import { useMemo, useState, type FormEvent } from 'react';
import { Plus, Download } from 'lucide-react';
import { DEMO_ACCOUNTS, read, type CrmShare } from '../lib/kmeSuite';
import { addComment, addCustomer, assign, changeStatus, createTicket, hoursLeft, isBreached, nextStatuses, setPriority, totals } from '../support';
import { actor, clearAll, loadSample, run, useStaffNames } from '../store';
import { liveMode } from '../lib/supabase';
import { KINDS, PRIORITIES, type Db, type Kind, type Priority, type Status, type Ticket, type View } from '../types';
import { EmptyState, ErrorLine, Field, Modal, Pill, ghostBtn, inputCls, primaryBtn, when, type Tone } from './ui';

const statusTone: Record<Status, Tone> = { Open: 'info', 'In progress': 'warn', 'Waiting on customer': 'muted', Resolved: 'good', Closed: 'muted' };
const prioTone: Record<Priority, Tone> = { Low: 'muted', Normal: 'info', High: 'warn', Urgent: 'bad' };
const th = 'px-3 py-2 text-left font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400';
const td = 'px-3 py-3 text-sm text-slate-200 align-top';
const demoStaff = DEMO_ACCOUNTS.map((a) => a.name);

function Stat({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: 'bad' | 'warn' }) {
  return (
    <div className="surface-panel rounded-xl p-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone === 'bad' ? 'text-rose-300' : tone === 'warn' ? 'text-amber-300' : 'text-white'}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

export function Due({ t }: { t: Ticket }) {
  if (t.status === 'Resolved' || t.status === 'Closed') return <span className="text-slate-400">{isBreached(t) ? 'Resolved late' : 'Resolved in time'}</span>;
  const h = hoursLeft(t);
  if (h < 0) return <span className="text-rose-300">Overdue by {Math.max(1, Math.round(-h))}h</span>;
  return <span className={h < 2 ? 'text-amber-300' : 'text-slate-300'}>{h < 1 ? 'Under 1h left' : `${Math.round(h)}h left`}</span>;
}

export function Overview({ db, onGo }: { db: Db; onGo: (v: View) => void }) {
  const t = totals(db);
  if (!db.customers.length && !db.tickets.length)
    return (
      <EmptyState title="No support data yet" body="Add your first customer to begin, or load sample data to look around.">
        <button type="button" className={primaryBtn} onClick={() => onGo('customers')}>Add a customer</button>
        {!liveMode && <button type="button" className={ghostBtn} onClick={loadSample}>Load sample data</button>}
      </EmptyState>
    );
  const urgent = db.tickets.filter((x) => x.status !== 'Resolved' && x.status !== 'Closed').sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, 5);
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Open" value={t.open} sub={`${t.unassigned} unassigned`} tone={t.unassigned ? 'warn' : undefined} />
        <Stat label="Past deadline" value={t.overdue} sub="Open and over their response time" tone={t.overdue ? 'bad' : undefined} />
        <Stat label="Open complaints" value={t.openComplaints} tone={t.openComplaints ? 'warn' : undefined} />
        <Stat label="Resolved within deadline" value={`${t.slaMetPct}%`} sub={t.resolved ? `${t.resolved} resolved, average ${t.avgResolutionHours.toFixed(1)}h` : 'Nothing resolved yet'} />
      </div>
      <section className="surface-panel rounded-xl p-4">
        <h2 className="mb-2 text-sm font-semibold text-white">Due next</h2>
        {urgent.length === 0 && <p className="text-sm text-slate-500">Nothing open.</p>}
        {urgent.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-3 border-t border-slate-800 py-2 text-sm first:border-t-0">
            <span className="min-w-0 truncate text-slate-200">{x.number} · {x.subject} <span className="text-slate-500">({x.customerName})</span></span>
            <span className="flex shrink-0 items-center gap-2"><Pill tone={prioTone[x.priority]}>{x.priority}</Pill><Due t={x} /></span>
          </div>
        ))}
        <button type="button" onClick={() => onGo('tickets')} className="mt-2 text-sm text-sky-300 hover:underline cursor-pointer">Open all tickets</button>
      </section>
      <p className="text-xs text-slate-500">Deadlines: urgent 4h, high 8h, normal 24h, low 72h; complaints never longer than 24h. Ticket counts are shared with KME BI. {!liveMode && <button type="button" onClick={clearAll} className="underline hover:text-slate-300 cursor-pointer">Clear all data</button>}</p>
    </div>
  );
}

function NewTicketModal({ db, onClose }: { db: Db; onClose: () => void }) {
  const [f, setF] = useState({ customerId: db.customers[0]?.id ?? '', subject: '', description: '', kind: 'Ticket' as Kind, priority: 'Normal' as Priority });
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const m = run((d, by) => createTicket(d, f, by));
    if (m) setErr(m);
    else onClose();
  };
  return (
    <Modal title="New ticket" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Customer">{(id) => (
          <select id={id} className={inputCls} value={f.customerId} onChange={(e) => set('customerId', e.target.value)}>
            {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ''}</option>)}
          </select>)}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">{(id) => <select id={id} className={inputCls} value={f.kind} onChange={(e) => set('kind', e.target.value as Kind)}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select>}</Field>
          <Field label="Priority">{(id) => <select id={id} className={inputCls} value={f.priority} onChange={(e) => set('priority', e.target.value as Priority)}>{PRIORITIES.map((k) => <option key={k}>{k}</option>)}</select>}</Field>
        </div>
        <Field label="Subject">{(id) => <input id={id} className={inputCls} value={f.subject} onChange={(e) => set('subject', e.target.value)} />}</Field>
        <Field label="What happened?">{(id) => <textarea id={id} rows={3} className={inputCls} value={f.description} onChange={(e) => set('description', e.target.value)} />}</Field>
        <ErrorLine error={err} />
        <div className="flex justify-end gap-2 pt-2"><button type="button" className={ghostBtn} onClick={onClose}>Cancel</button><button type="submit" className={primaryBtn}>Create ticket</button></div>
      </form>
    </Modal>
  );
}

function TicketModal({ id, db, onClose }: { id: string; db: Db; onClose: () => void }) {
  const t = db.tickets.find((x) => x.id === id);
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [resolution, setResolution] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const staff = useStaffNames(demoStaff);
  if (!t) return null;
  const go = (to: Status) => {
    const m = run((d, by) => changeStatus(d, t.id, to, by, resolution));
    setErr(m);
    if (!m) setResolution('');
  };
  const closed = t.status === 'Closed';
  return (
    <Modal title={`${t.number} · ${t.subject}`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><Pill tone={statusTone[t.status]}>{t.status}</Pill><Pill tone={prioTone[t.priority]}>{t.priority}</Pill><Pill tone="muted">{t.kind}</Pill><Due t={t} /></div>
        <p className="text-slate-400">{t.customerName} · opened {when(t.createdAt)}{t.reopened ? ` · reopened ${t.reopened}×` : ''}</p>
        <p className="text-slate-200">{t.description}</p>
        {t.resolution && <p className="rounded-lg border border-emerald-500/30 p-2 text-emerald-200">Resolution: {t.resolution}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Assigned to">{(fid) => (
            <select id={fid} className={inputCls} disabled={closed} value={t.assignee} onChange={(e) => setErr(run((d) => assign(d, t.id, e.target.value)))}>
              <option value="">Unassigned</option>{staff.map((s) => <option key={s}>{s}</option>)}
            </select>)}</Field>
          <Field label="Priority">{(fid) => (
            <select id={fid} className={inputCls} disabled={t.status === 'Resolved' || closed} value={t.priority} onChange={(e) => setErr(run((d) => setPriority(d, t.id, e.target.value as Priority)))}>
              {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
            </select>)}</Field>
        </div>
        {t.status === 'In progress' && <Field label="Resolution (needed to resolve)">{(fid) => <input id={fid} className={inputCls} value={resolution} onChange={(e) => setResolution(e.target.value)} />}</Field>}
        <div className="flex flex-wrap gap-2">
          {nextStatuses(t.status).map((s) => <button key={s} type="button" className={s === 'Resolved' || s === 'Closed' ? primaryBtn : ghostBtn} onClick={() => go(s)}>{t.status === 'Resolved' && s === 'In progress' ? 'Reopen' : s === 'In progress' && t.status === 'Open' ? 'Start work' : `Mark ${s.toLowerCase()}`}</button>)}
        </div>
        <ErrorLine error={err} />
        <div>
          <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Conversation</p>
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {t.comments.length === 0 && <p className="text-slate-500">No comments yet.</p>}
            {t.comments.map((c) => (
              <p key={c.id} className={`rounded-lg border px-2 py-1.5 ${c.internal ? 'border-amber-500/30 text-amber-100' : 'border-slate-700 text-slate-200'}`}>
                <span className="text-xs text-slate-400">{c.by} · {when(c.at)}{c.internal ? ' · internal' : ''}</span><br />{c.text}
              </p>
            ))}
          </div>
        </div>
        {!closed && (
          <form onSubmit={(e) => { e.preventDefault(); const m = run((d, by) => addComment(d, t.id, text, internal, by)); setErr(m); if (!m) setText(''); }} className="space-y-2">
            <input aria-label="Add a comment" className={inputCls} placeholder="Reply to the customer or leave a note" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />Internal note (not for the customer)</label>
              <button type="submit" className={primaryBtn}>Add</button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

export function TicketsView({ db }: { db: Db }) {
  const [filter, setFilter] = useState<'open' | 'all' | 'overdue' | 'complaints'>('open');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => db.tickets.filter((t) => {
    const open = t.status !== 'Resolved' && t.status !== 'Closed';
    return filter === 'all' ? true : filter === 'open' ? open : filter === 'overdue' ? open && isBreached(t) : open && t.kind === 'Complaint';
  }), [db.tickets, filter]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter tickets" className="flex gap-1">
          {(['open', 'overdue', 'complaints', 'all'] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`rounded-lg px-3 py-1.5 text-xs cursor-pointer ${filter === f ? 'bg-sky-400/15 text-sky-300' : 'text-slate-400 hover:bg-slate-800'}`}>{f[0].toUpperCase() + f.slice(1)}</button>
          ))}
        </div>
        <button type="button" className={primaryBtn} disabled={!db.customers.length} title={db.customers.length ? undefined : 'Add a customer first'} onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" />New ticket</button>
      </div>
      {rows.length === 0 ? <EmptyState title="No tickets here" body={db.tickets.length ? 'Nothing matches this filter.' : 'Raise a ticket when a customer asks for help, complains or requests a service.'} /> : (
        <div className="surface-panel overflow-x-auto rounded-xl">
          <table className="w-full min-w-[760px]">
            <thead><tr className="border-b border-slate-800"><th className={th}>Ticket</th><th className={th}>Priority</th><th className={th}>Status</th><th className={th}>Assigned</th><th className={th}>Deadline</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-slate-800/60 last:border-0 hover:bg-slate-900/50">
                  <td className={td}><button type="button" onClick={() => setOpenId(t.id)} className="text-left font-medium text-white hover:text-sky-300 cursor-pointer">{t.number} · {t.subject}</button><p className="text-xs text-slate-500">{t.customerName} · {t.kind}</p></td>
                  <td className={td}><Pill tone={prioTone[t.priority]}>{t.priority}</Pill></td>
                  <td className={td}><Pill tone={statusTone[t.status]}>{t.status}</Pill></td>
                  <td className={td}>{t.assignee || <span className="text-amber-300">Unassigned</span>}</td>
                  <td className={td}><Due t={t} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <NewTicketModal db={db} onClose={() => setAdding(false)} />}
      {openId && <TicketModal id={openId} db={db} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function CustomerModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: '', email: '', company: '' });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const m = run((d) => addCustomer(d, f));
    if (m) setErr(m);
    else onClose();
  };
  return (
    <Modal title="Add customer" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name">{(id) => <input id={id} className={inputCls} value={f.name} onChange={(e) => set('name', e.target.value)} />}</Field>
        <Field label="Email">{(id) => <input id={id} type="email" className={inputCls} value={f.email} onChange={(e) => set('email', e.target.value)} />}</Field>
        <Field label="Company">{(id) => <input id={id} className={inputCls} value={f.company} onChange={(e) => set('company', e.target.value)} />}</Field>
        <ErrorLine error={err} />
        <div className="flex justify-end gap-2 pt-2"><button type="button" className={ghostBtn} onClick={onClose}>Cancel</button><button type="submit" className={primaryBtn}>Save customer</button></div>
      </form>
    </Modal>
  );
}

export function CustomersView({ db }: { db: Db }) {
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const accounts = useMemo(() => [...new Set((read<CrmShare>('crm')?.data.deals ?? []).map((d) => d.account).filter(Boolean))], []);
  const importCrm = () => {
    let added = 0;
    for (const name of accounts) if (!run((d) => addCustomer(d, { name, email: '', company: name }))) added++;
    setNote(added ? `Imported ${added} account(s) from KME CRM.` : 'Every CRM account is already here.');
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={ghostBtn} disabled={!accounts.length} title={accounts.length ? undefined : 'No accounts shared by KME CRM yet'} onClick={importCrm}><Download className="h-3.5 w-3.5" />Import from KME CRM{accounts.length ? ` (${accounts.length})` : ''}</button>
        <button type="button" className={primaryBtn} onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" />Add customer</button>
      </div>
      {note && <p role="status" className="text-sm text-slate-300">{note}</p>}
      {db.customers.length === 0 ? <EmptyState title="No customers" body="Add the people and companies you support, or import accounts from KME CRM." /> : (
        <div className="surface-panel overflow-x-auto rounded-xl">
          <table className="w-full min-w-[560px]">
            <thead><tr className="border-b border-slate-800"><th className={th}>Customer</th><th className={th}>Company</th><th className={th}>Open tickets</th><th className={th}>All tickets</th></tr></thead>
            <tbody>
              {db.customers.map((c) => {
                const mine = db.tickets.filter((t) => t.customerId === c.id);
                return (
                  <tr key={c.id} className="border-b border-slate-800/60 last:border-0">
                    <td className={td}><p className="font-medium text-white">{c.name}</p><p className="text-xs text-slate-500">{c.email}</p></td>
                    <td className={td}>{c.company}</td>
                    <td className={td}>{mine.filter((t) => t.status !== 'Resolved' && t.status !== 'Closed').length}</td>
                    <td className={td}>{mine.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {adding && <CustomerModal onClose={() => setAdding(false)} />}
    </div>
  );
}
export { actor };
