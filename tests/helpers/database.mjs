import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
export async function setup() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated;create role service_role bypassrls;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,is_anonymous boolean);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role',true)$$;
create publication supabase_realtime;`)
  for (const path of fs.readdirSync('supabase/migrations').sort())
    await db.exec(fs.readFileSync('supabase/migrations/' + path, 'utf8'))
  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values('11111111-1111-4111-a111-111111111111','test@example.invalid',now());
insert into slate_private.members values ('test@example.invalid','self');
update slate_private.directory set people='[{"id":"self","name":"Test member","color":1}]',projects='[{"id":"build","name":"Build","color":2}]';`)
  const rpc = async (op, args = {}, secret = null) => {
    const user = secret === null
    return db.transaction(async (tx) => {
      await tx.exec(
        `set local role ${user ? 'authenticated' : 'service_role'};set local request.jwt.claim.role='${user ? 'authenticated' : 'service_role'}';set local request.jwt.claim.sub='${user ? '11111111-1111-4111-a111-111111111111' : ''}'`,
      )
      const query = user
        ? 'select public.slate_integrations($1,$2::jsonb) as data'
        : 'select public.slate_mcp($1,$3,$2::jsonb) as data'
      return (
        await tx.query(query, user ? [op, JSON.stringify(args)] : [op, JSON.stringify(args), secret])
      ).rows[0].data
    })
  }
  return { rpc, db }
}
