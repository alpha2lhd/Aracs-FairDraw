-- Entries created by the new form have no Auth identity. Existing Auth-owned
-- entries retain their foreign key, unique owner and private 'mine' access.
create extension if not exists pgcrypto with schema extensions;
alter table fairdraw.entries drop constraint entries_pkey,
  drop constraint entries_number_key, alter column uid drop not null,
  add primary key(number), add unique(uid);
create unique index fd_email on fairdraw.entries(lower(btrim(email)));
create unique index fd_phone on fairdraw.entries((form->>'phone'));

create table fairdraw.participant_access (
  number text primary key references fairdraw.entries(number) on delete cascade,
  password_hash text not null,
  session_hash bytea unique,
  expires_at timestamptz,
  failures int not null default 0,
  blocked_until timestamptz
);
alter table fairdraw.participant_access enable row level security;
revoke all on fairdraw.participant_access from public,anon,authenticated,service_role;

create function fairdraw.phone(raw text) returns text
language plpgsql immutable strict set search_path='' as $$
declare
 p text := regexp_replace(translate(raw, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'[[:space:]().-]','','g');
begin
 if p ~ '^0[567][0-9]{8}$' then return '+213'||substr(p,2); end if;
 if left(p,2)='00' then p:='+'||substr(p,3); end if;
 if left(p,3)='213' then p:='+'||p; end if;
 if left(p,4)='+213' then
   if p ~ '^[+]213[567][0-9]{8}$' then return p; end if;
 elsif p ~ '^[+][1-9][0-9]{7,14}$' then return p;
 end if;
 return null;
end $$;
revoke all on function fairdraw.phone(text) from public,anon,authenticated,service_role;

-- Keep the previously published site working during rollout. The first new
-- entry closes the old email-only endpoint. Both paths lock the contest row.
create function fairdraw.guard_registration() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.uid is not null then
   if exists(select from fairdraw.participant_access) then raise exception 'refresh registration form'; end if;
 elsif fairdraw.phone(new.form->>'phone') is null or fairdraw.phone(new.form->>'phone')<>new.form->>'phone' then
   raise exception 'invalid phone';
 end if;
 return new;
end $$;
revoke all on function fairdraw.guard_registration() from public,anon,authenticated,service_role;
create trigger fd_guard before insert on fairdraw.entries
 for each row execute function fairdraw.guard_registration();

create function fairdraw.participant(op text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 item fairdraw.entries;
 access_row fairdraw.participant_access;
 c fairdraw.contest;
 address text;
 mobile text;
 secret text;
 hashed text;
 session_key text;
 data jsonb;
 k text;
 stamp timestamptz;
begin
 if jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>18000
 then raise exception 'invalid request'; end if;
 if op='has_legacy' then
   return to_jsonb(exists(select from fairdraw.entries where uid is not null));
 end if;
 if op in ('mine','logout') then
   if coalesce(payload->>'token','') !~ '^[0-9a-f]{64}$' then return null; end if;
   select * into access_row from fairdraw.participant_access
     where session_hash=sha256(convert_to(payload->>'token','UTF8')) and expires_at>clock_timestamp()
     for update;
   if not found then return null; end if;
   if op='logout' then
     update fairdraw.participant_access set session_hash=null,expires_at=null where number=access_row.number;
     return null;
   end if;
   return (select to_jsonb(e)-'uid' from fairdraw.entries e where number=access_row.number);
 end if;

 secret:=payload->>'password';
 if jsonb_typeof(payload->'password') is distinct from 'string'
    or char_length(btrim(secret))<8 or octet_length(secret)>72 then raise exception 'invalid password'; end if;
 session_key:=encode(extensions.gen_random_bytes(32),'hex');
 if op='register' then
   address:=lower(btrim(payload->>'email'));
   mobile:=fairdraw.phone(payload->>'phone');
   if jsonb_typeof(payload->'phone') is distinct from 'string' or mobile is null then raise exception 'invalid phone'; end if;
   if jsonb_typeof(payload->'email') is distinct from 'string' or address is null or length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:].]+$'
     then raise exception 'invalid email'; end if;
   if exists(select from fairdraw.staff s join auth.users u on u.id=s.uid
       where lower(u.email)=address or s.uid=auth.uid())
     or exists(select from fairdraw.first_organizer where email=address)
     then raise exception 'staff cannot enter'; end if;
   data:=payload->'form';
   if jsonb_typeof(data) is distinct from 'object' or octet_length(data::text)>16000
      or (data - array['name','city','instagram','team','title','category','problem','solution','evidence','agreed']) <> '{}'
      or (data->'agreed') is distinct from 'true'::jsonb then raise exception 'invalid form'; end if;
   foreach k in array array['name','city','instagram','title','category','problem','solution','team','evidence'] loop
     if k in ('team','evidence') and not (data ? k) then continue; end if;
     if jsonb_typeof(data->k) is distinct from 'string'
       or (k not in ('team','evidence') and (data->>k) !~ '[^[:space:]]')
       or length(data->>k)>(case when k in ('problem','solution') then 1600 when k='evidence' then 500 else 100 end)
       then raise exception 'invalid field'; end if;
   end loop;
   if (data->>'instagram') !~ '^[A-Za-z0-9_.]{1,30}$' or
     (coalesce(data->>'evidence','')<>'' and (data->>'evidence') !~ '^https://[^[:space:]]+$')
     then raise exception 'invalid contact'; end if;
   if not exists(select from fairdraw.contest where singleton and locked_at is null and now()>=opens and now()<closes)
     then raise exception 'registration closed'; end if;
   -- Perform slow work before locking the contest. Recheck dates under lock.
   hashed:=extensions.crypt(secret,extensions.gen_salt('bf',10));
   select * into strict c from fairdraw.contest where singleton for update;
   stamp:=clock_timestamp();
   if c.locked_at is not null or c.opens is null or stamp<c.opens or stamp>=c.closes
     then raise exception 'registration closed'; end if;
   begin
     insert into fairdraw.entries(email,form,submitted_at)
       values(address,data||jsonb_build_object('phone',mobile),stamp) returning * into item;
   exception when unique_violation then return jsonb_build_object('error','duplicate');
   end;
   insert into fairdraw.participant_access(number,password_hash) values(item.number,hashed);
   insert into fairdraw.audit(action,detail) values('submit',to_jsonb(item.number));
 elsif op='login' then
   address:=lower(btrim(payload->>'identifier'));
   mobile:=fairdraw.phone(address);
   select a.* into access_row from fairdraw.participant_access a join fairdraw.entries e using(number)
     where lower(btrim(e.email))=address or e.form->>'phone'=mobile for update of a;
   if not found then
     perform extensions.crypt(secret,extensions.gen_salt('bf',10));
     return jsonb_build_object('error','invalid_login');
   end if;
   if access_row.blocked_until>clock_timestamp() then return jsonb_build_object('error','wait'); end if;
   if extensions.crypt(secret,access_row.password_hash) is distinct from access_row.password_hash then
     update fairdraw.participant_access set
       blocked_until=case when failures>=4 then clock_timestamp()+interval '10 minutes' end,
       failures=case when failures>=4 then 0 else failures+1 end where number=access_row.number;
     return jsonb_build_object('error','invalid_login');
   end if;
   select * into strict item from fairdraw.entries where number=access_row.number;
 else raise exception 'invalid request';
 end if;
 update fairdraw.participant_access set session_hash=sha256(convert_to(session_key,'UTF8')),
   expires_at=clock_timestamp()+interval '14 days', failures=0, blocked_until=null where number=item.number;
 return jsonb_build_object('token',session_key,'entry',to_jsonb(item)-'uid');
end $$;

create function public.fairdraw_participant(op text, payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$
 select fairdraw.participant(op,payload)
$$;
revoke all on function fairdraw.participant(text,jsonb),public.fairdraw_participant(text,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function fairdraw.participant(text,jsonb),public.fairdraw_participant(text,jsonb)
 to anon,authenticated;
