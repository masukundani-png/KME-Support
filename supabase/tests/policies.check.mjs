import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
// Runs the migrations on an in-memory Postgres with stand-ins for Supabase's auth and storage, then tries to break the rules.

const OWN='11111111-1111-1111-1111-111111111111',MGR='22222222-2222-2222-2222-222222222222',MGR2='44444444-4444-4444-4444-444444444444',NOBODY='33333333-3333-3333-3333-333333333333';
let pass=0,fail=0;
const db=new PGlite();
async function as(uid){await db.exec('reset role');if(uid){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('set role authenticated');}else{await db.query("select set_config('request.jwt.claim.sub','',false)");await db.exec('set role anon');}}
async function ok(name,fn){try{await fn();pass++;console.log('  ok  ',name)}catch(e){fail++;console.log('  FAIL',name,'-',e.message)}}
async function rejects(name,sql,params,re){await ok(name,async()=>{let err=null;try{await db.query(sql,params||[])}catch(e){err=e}if(!err)throw new Error('expected an error');if(re&&!re.test(err.message))throw new Error('wrong error: '+err.message)})}
async function zero(name,sql,params){await ok(name,async()=>{const r=await db.query(sql,params||[]);if((r.affectedRows??r.rows.length)!==0)throw new Error('expected 0 rows, got '+(r.affectedRows??r.rows.length))})}
(async()=>{
await db.exec(`
create role anon nologin; create role authenticated nologin;
grant usage on schema public to anon, authenticated;
create schema auth; create schema storage;
grant usage on schema auth, storage to anon, authenticated;
create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects(id uuid default gen_random_uuid() primary key, bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
grant select, insert on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
grant execute on function storage.foldername(text) to authenticated;
`);
for (const f of ['0001_profiles.sql', '0002_support.sql', '0001_profiles.sql']) await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
await db.exec(`insert into auth.users(id,email) values ('${OWN}','owner@x.co'),('${MGR}','mgr@x.co'),('${MGR2}','mgr2@x.co'),('${NOBODY}','none@x.co');`);
await db.exec(`delete from public.profiles where id='${NOBODY}'; update public.profiles set role='Owner' where id='${OWN}';`);
console.log('profiles:',(await db.query('select email,role from public.profiles order by email')).rows.map(r=>r.email+':'+r.role).join(' '));

console.log('\nprofiles');
await as(MGR);
await zero('manager cannot promote self',`update public.profiles set role='Owner' where id='${MGR}'`);
await as(NOBODY);
await ok('user without profile sees no profiles',async()=>{if((await db.query('select * from public.profiles')).rows.length)throw new Error('saw rows')});

console.log('\nsupport');
await as(MGR);
let cust,t;
await ok('manager adds customer',async()=>{cust=(await db.query("insert into public.support_customers(name,email) values ('Thabo','t@x.co') returning id")).rows[0].id});
await as(NOBODY);
await rejects('non-staff cannot add customer',"insert into public.support_customers(name) values ('x')",[],/row-level security/);
await as(MGR);
await ok('ticket: server sets status, due date and author',async()=>{
 t=(await db.query("insert into public.support_tickets(customer_id,subject,description,kind,priority,status,due_at,created_by,resolved_at) values ($1,'s','d','Complaint','Low','Resolved','2099-01-01',$2,now()) returning *",[cust,OWN])).rows[0];
 if(t.status!=='Open')throw new Error('status '+t.status);
 if(t.created_by!==MGR)throw new Error('author spoofed');
 const hrs=(new Date(t.due_at)-new Date(t.created_at))/3.6e6; if(Math.round(hrs)!==24)throw new Error('due hours '+hrs+' (complaint low should be 24)');
 if(t.resolved_at)throw new Error('resolved_at set'); if(Number(t.number)<1)throw new Error('no number')});
await rejects('cannot start without assignee',`update public.support_tickets set status='In progress' where id='${t.id}'`,[],/Assign the ticket/);
await rejects('cannot skip to resolved',`update public.support_tickets set status='Resolved', resolution='x' where id='${t.id}'`,[],/cannot move/);
await ok('assign then start',async()=>{await db.query(`update public.support_tickets set assignee='${MGR}' where id='${t.id}'`);await db.query(`update public.support_tickets set status='In progress' where id='${t.id}'`)});
await rejects('resolve needs a note',`update public.support_tickets set status='Resolved' where id='${t.id}'`,[],/Write what was done/);
await ok('resolve with note sets resolved_at',async()=>{const r=(await db.query(`update public.support_tickets set status='Resolved', resolution='Fixed' where id='${t.id}' returning resolved_at`)).rows[0];if(!r.resolved_at)throw new Error('no resolved_at')});
await ok('reopen counts and restarts the clock',async()=>{const r=(await db.query(`update public.support_tickets set status='In progress' where id='${t.id}' returning reopened, resolved_at, due_at`)).rows[0];if(r.reopened!==1||r.resolved_at)throw new Error(JSON.stringify(r))});
await ok('priority change keeps the clock from creation',async()=>{const r=(await db.query(`update public.support_tickets set priority='Urgent' where id='${t.id}' returning due_at, created_at`)).rows[0];const h=(new Date(r.due_at)-new Date(r.created_at))/3.6e6;if(Math.round(h)!==4)throw new Error('hours '+h)});
await ok('cannot rewrite number, author or created date',async()=>{const r=(await db.query(`update public.support_tickets set created_by='${OWN}', created_at='2000-01-01', customer_id=customer_id returning created_by, created_at`)).rows[0];if(r.created_by!==MGR||new Date(r.created_at).getFullYear()<2020)throw new Error('changed')});
await ok('comment author is forced',async()=>{const r=(await db.query(`insert into public.support_comments(ticket_id,author_id,body) values ('${t.id}','${OWN}','hello') returning author_id`)).rows[0];if(r.author_id!==MGR)throw new Error('spoofed')});
await ok('resolve and close',async()=>{await db.query(`update public.support_tickets set status='Resolved', resolution='Fixed again' where id='${t.id}'`);await db.query(`update public.support_tickets set status='Closed' where id='${t.id}'`)});
await rejects('closed ticket cannot change',`update public.support_tickets set subject='new' where id='${t.id}'`,[],/closed ticket cannot be changed/);
await rejects('closed ticket takes no comments',`insert into public.support_comments(ticket_id,body) values ('${t.id}','late')`,[],/closed ticket cannot take/);
await rejects('tickets cannot be deleted',`delete from public.support_tickets where id='${t.id}'`,[],/permission denied/);
await rejects('comments cannot be edited',`update public.support_comments set body='x'`,[],/permission denied/);
await as(NOBODY);
await ok('non-staff sees no tickets',async()=>{if((await db.query('select * from public.support_tickets')).rows.length)throw new Error('saw tickets')});
await as(null);
await rejects('anonymous cannot read tickets','select * from public.support_tickets',[],/permission denied/);

console.log('\n'+pass+' passed, '+fail+' failed');process.exit(fail?1:0);
})().catch(e=>{console.error('HARNESS ERROR',e.message);process.exit(2)});
