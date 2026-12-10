'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();
const id=(n)=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [admin,editor,student,other,paid,free,draft,legacy,one,two,three,four,ev]=Array.from({length:13},(_,i)=>id(i+1));
const who=(u)=>db.exec(`reset role; set role authenticated; set request.jwt.claim.sub='${u}';`);
const deny=(stmt,code)=>assert.rejects(db.query(stmt),e=>e.code===code);
(async()=>{
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claim.role',true),'')$$;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, created_at timestamptz default now(), raw_user_meta_data jsonb default '{}');
create table storage.buckets(id text primary key, name text, public boolean);
create table storage.objects(id uuid, bucket_id text, name text, owner uuid);
grant usage on schema auth,storage to authenticated,anon,service_role;
`);
let dir=path.join(__dirname,'../supabase/migrations');
const names=fs.readdirSync(dir).sort();
for(const n of names){
 if(n.startsWith('20261209163000')) await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values ('${editor}','communitymanager@kunsanggar.com',now()) on conflict(id) do update set email=excluded.email,email_confirmed_at=excluded.email_confirmed_at;
    update profiles set role='CONTENT_MANAGER' where id='${editor}';
 `);
 const sql=fs.readFileSync(path.join(dir,n),'utf8').replace(/^create extension if not exists pgcrypto;\s*$/gim,''); // PGlite's PostgreSQL already supplies gen_random_uuid().
 try {await db.exec(sql)}catch(e){throw new Error(n+': '+e.message,{cause:e});}
}
await db.exec(`grant select,update,insert on public.enrollments to authenticated;
insert into auth.users(id,email) values ('${admin}','qa-admin@example.invalid'),('${student}','qa-pupil@example.invalid'),('${other}','qa-other@example.invalid');
update profiles set role='ADMIN' where id='${admin}';
insert into programs(id,slug,title,status,access_level,enrollment_payment_mode,allow_self_enrollment) values
 ('${paid}','qa-paid','QA Paid','PUBLISHED','PUBLIC','PAID',true),
 ('${free}','qa-free','QA Free','PUBLISHED','PUBLIC','FREE',true),
 ('${draft}','qa-draft','QA Draft','DRAFT','PUBLIC','PAID',false),
 ('${legacy}','qa-legacy','QA Legacy','PUBLISHED','PUBLIC','UNCONFIGURED',true);
insert into enrollments(id,user_id,program_id,status) values
 ('${one}','${student}','${paid}','PENDING'),('${two}','${student}','${free}','PENDING'),
 ('${three}','${student}','${draft}','PENDING'),('${four}','${student}','${legacy}','PENDING');
insert into events(id,slug,title,program_id,status) values ('${ev}','qa-event','QA event','${paid}','PUBLISHED');
`);
await who(editor);await deny(`select admin_waive_program_enrollment('${one}','not admin')`,'42501');await deny('select * from admin_program_waiver_states()','42501');
await who(student);await deny(`select admin_waive_program_enrollment('${one}','self')`,'42501');await deny('select * from program_enrollment_waiver_audit','42501');
await db.exec('reset role;set role anon');await deny(`select admin_waive_program_enrollment('${one}','anon')`,'42501');
await who(admin);
await deny(`update enrollments set status='ACTIVE' where id='${one}'`,'P0001');
await deny(`select admin_waive_program_enrollment('${one}',E' \\t\\n ')`,'22023');
await deny(`select admin_waive_program_enrollment('${two}','free')`,'22023');
await deny(`select admin_waive_program_enrollment('${three}','draft')`,'22023');
assert.deepEqual((await db.query('select * from admin_program_waiver_states() order by enrollment_id')).rows,[{enrollment_id:one,waiver_state:'ELIGIBLE'},{enrollment_id:four,waiver_state:'ELIGIBLE'}]);
assert.equal((await db.query(`select admin_waive_program_enrollment('${one}','  Scholarship QA  ') as s`)).rows[0].s,'ACTIVE');
assert.equal((await db.query(`select waiver_state from admin_program_waiver_states() where enrollment_id='${one}'`)).rows[0].waiver_state,'WAIVED');
await deny(`select admin_waive_program_enrollment('${one}','duplicate')`,'22023');
await deny(`update enrollments set user_id='${other}' where id='${one}'`,'P0001');
await db.exec(`update enrollments set status='CANCELLED' where id='${one}';update enrollments set status='PENDING' where id='${one}';`);
await deny(`update enrollments set status='ACTIVE' where id='${one}'`,'P0001');
assert.equal((await db.query(`select admin_waive_program_enrollment('${four}','Legacy scholarship') as s`)).rows[0].s,'ACTIVE');
await db.exec('reset role');
assert.equal((await db.query(`select count(*)::int as n from program_enrollment_waiver_audit where authorized_by='${admin}' and consumed`)).rows[0].n,2);
assert.equal((await db.query(`select reason from program_enrollment_waiver_audit where enrollment_id='${one}'`)).rows[0].reason,'Scholarship QA');
assert.equal((await db.query(`select enrollment_payment_mode from programs where id='${legacy}'`)).rows[0].enrollment_payment_mode,'UNCONFIGURED');
assert.equal((await db.query('select count(*)::int as n from class_registrations')).rows[0].n,0);
console.log('OK: full SQL migration chain, admin-only, paid/unconfigured, no direct approval, mandatory reason, scope, audit, revocation, no fake payment');
})().then(()=>db.close()).catch(async e=>{console.error(e);await db.close();process.exitCode=1});
