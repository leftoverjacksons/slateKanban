import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js'
import { handler } from '../supabase/functions/slate-mcp/server.ts'
import { endpoint, clients } from '../supabase/functions/slate-mcp/clients.ts'
import { setup } from './helpers/database.mjs'

test('MCP client with isolated PostgreSQL: consent, scoped edits, history, expiry and revocation', async (t) => {
  const { db, rpc } = await setup()
  t.after(() => db.close())
  const serve = handler((op, secret, args) => rpc(op, args, secret))
  const fetchFn = async (url, init) => {
    if (!url.toString().startsWith(endpoint)) return new Response(null, { status: 401 })
    return serve(new Request(url, init))
  }
  const start = await fetchFn(endpoint)
  assert.equal(start.status, 401)
  assert.match(start.headers.get('www-authenticate'), /resource_metadata=/)
  assert.equal(
    (
      await fetchFn(endpoint + '/register', {
        method: 'POST',
        body: JSON.stringify({ redirect_uris: ['https://example.invalid/callback'] }),
      })
    ).status,
    400,
  )
  const redirectUrl = clients.claude.callback
  let tokens, registration, verifier, redirect
  const provider = {
    redirectUrl,
    clientMetadata: {
      redirect_uris: [redirectUrl],
      client_name: 'Test',
      token_endpoint_auth_method: 'none',
    },
    clientInformation: () => registration,
    saveClientInformation: (c) => (registration = c),
    tokens: () => tokens,
    saveTokens: (ts) => (tokens = ts),
    redirectToAuthorization: (u) => (redirect = u),
    codeVerifier: () => verifier,
    saveCodeVerifier: (v) => (verifier = v),
    state: () => 'test-state',
  }
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    authProvider: provider,
    fetch: fetchFn,
  })
  const client = new Client({ name: 'Local QA', version: '1' })
  await assert.rejects(client.connect(transport), UnauthorizedError)
  assert.equal(registration.client_id, 'claude')
  const response = await fetchFn(redirect)
  assert.equal(response.status, 302)
  const params = new URLSearchParams(new URL(response.headers.get('location')).hash.split('?')[1])
  assert.equal(params.get('state'), 'test-state')
  const approval = { client: 'claude', challenge: params.get('challenge'), write: true }
  const { code } = await rpc('authorize', approval)
  const exchange = (c, v) =>
    fetchFn(endpoint + '/token', {
      method: 'POST',
      body: new URLSearchParams({
        code: c,
        client_id: 'claude',
        redirect_uri: redirectUrl,
        code_verifier: v,
        grant_type: 'authorization_code',
      }),
    })
  assert.equal((await exchange(code, 'a'.repeat(43))).status, 400)
  await transport.finishAuth(code)
  assert.equal((await exchange(code, verifier)).status, 400)
  const open = async (token) => {
    const newClient = new Client({ name: 'Test', version: '1' })
    const conn = new StreamableHTTPClientTransport(new URL(endpoint), {
      fetch: fetchFn,
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    })
    await newClient.connect(conn)
    t.after(() => newClient.close())
    return newClient
  }
  const connected = await open(tokens.access_token)
  const list = await connected.listTools()
  assert.equal(list.tools.length, 5)
  const call = async (name, args = {}) =>
    JSON.parse((await connected.callTool({ name, arguments: args })).content[0].text)
  const info = await call('list_projects')
  assert.equal(info.me, 'self')
  const args = {
    request_id: 'test-0001',
    title: 'Review new order',
    reason: 'Email follow-up',
    project: 'build',
    source_url: 'https://example.org/orders',
  }
  const { task } = await call('create_task', args)
  assert.equal(task.owner, info.me)
  assert.equal(task.status, 'inbox')
  assert.ok((await call('create_task', args)).duplicate)
  const search = await call('get_tasks', { query: 'REVIEW', owner: '@me' })
  assert.equal(search.total, 1)
  const { revision } = await call('get_task', { id: task.id })
  const patch = {
    revision,
    id: task.id,
    reason: 'Another email',
    note: 'Confirmed',
    suggest_status: 'doing',
  }
  const update = await call('update_task', patch)
  assert.equal(update.task.suggestedStatus, 'doing')
  assert.equal(update.task.status, 'inbox')
  assert.ok((await call('update_task', patch)).error)
  for (const field of ['due', 'owner', 'status', 'links', 'start', 'hours']) {
    await assert.rejects(call('update_task', { ...patch, [field]: 'changed' }))
  }
  await assert.rejects(call('create_task', { ...args, source_url: 'javascript:alert()' }))
  const events = await rpc('activity')
  assert.deepEqual(
    events.map((e) => e.changes[0].action),
    ['Updated', 'Created'],
  )
  assert.equal(events[0].origin, 'claude')
  assert.equal(events[0].changes[0].before.notes, '')
  const grant = (await rpc('list'))[0]
  const rotated = await rpc('refresh', { client: 'claude' }, tokens.refresh_token)
  assert.equal(await rpc('refresh', { client: 'claude' }, tokens.refresh_token), null)
  assert.equal(await rpc('check', {}, tokens.access_token), null)
  await rpc('revoke', { id: grant.id })
  assert.equal(await rpc('check', {}, rotated.access_token), null)
  const readCode = await rpc('authorize', { ...approval, write: false })
  const readOnly = await (await exchange(readCode.code, verifier)).json()
  const readonlyClient = await open(readOnly.access_token)
  assert.equal((await readonlyClient.listTools()).tools.length, 3)
  await assert.rejects(readonlyClient.callTool({ name: 'create_task', arguments: args }))
  await assert.rejects(rpc('create_task', args, readOnly.access_token))
  await db.exec("update slate_private.connectors set access_until=now()-interval '1 hour'")
  assert.equal(await rpc('check', {}, readOnly.access_token), null)
  await db.exec('delete from slate_private.members')
  assert.equal(await rpc('refresh', { client: 'claude' }, readOnly.refresh_token), null)
})

test('Gantt scheduling checks current grant, revision, dates and linked tasks on every call', async (t) => {
  const { db, rpc } = await setup()
  t.after(() => db.close())
  const own = {
    id: 'mine',
    title: 'Assembly',
    owner: 'self',
    status: 'todo',
    project: 'build',
    start: '2028-02-25',
    due: '2028-02-27',
    baseline: ['2028-02-25', '2028-02-27'],
    hours: 12,
  }
  const next = {
    id: 'next',
    title: 'Test',
    owner: '',
    status: 'todo',
    project: 'build',
    start: '2028-02-28',
    due: '2028-03-01',
    links: [{ id: 'mine', type: 'FS' }],
  }
  const other = { ...next, id: 'other', owner: 'someone', links: [{ id: 'mine', type: 'SS' }] }
  for (const task of [own, next, other])
    await db.query('insert into slate_private.tasks values($1,1,$2)', [task.id, JSON.stringify(task)])
  const clientInfo = { client: 'chatgpt', challenge: 'a'.repeat(43) }
  const grant = async (write, schedule) => {
    const { code } = await rpc('authorize', { ...clientInfo, write, schedule })
    return rpc('exchange', clientInfo, code)
  }
  await assert.rejects(grant(false, 'team'))
  const readOnly = await grant(false)
  const readId = (await rpc('list'))[0].id
  await assert.rejects(rpc('set_schedule', { id: readId, schedule: 'team' }))
  const writable = await grant(true)
  const { id, schedule } = (await rpc('list')).find((g) => g.write)
  assert.equal(schedule, 'off')
  const scope = async (schedule) => rpc('set_schedule', { id, schedule })
  const serve = handler((op, secret, args) => rpc(op, args, secret))
  const client = new Client({ name: 'Schedule test', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(endpoint), {
      fetch: async (url, init) => serve(new Request(url, init)),
      requestInit: { headers: { Authorization: 'Bearer ' + writable.access_token } },
    }),
  )
  t.after(() => client.close())
  const tool = 'reschedule_task'
  const find = async () => (await client.listTools()).tools.find((t) => t.name === tool)
  const call = async (args) =>
    JSON.parse((await client.callTool({ name: tool, arguments: args })).content[0].text)
  const patch = { id: own.id, revision: 0, reason: 'Supplier delay', due: '2028-02-29' }
  assert.equal(await find(), undefined)
  await assert.rejects(call(patch))
  await assert.rejects(rpc(tool, patch, writable.access_token))
  await assert.rejects(rpc(tool, patch, readOnly.access_token))
  await assert.rejects(scope('invalid'))
  await scope('mine')
  assert.match((await find()).description, /assigned/)
  for (const id of [next.id, other.id]) assert.match((await call({ ...patch, id })).error, /assigned/)
  for (const invalid of [
    { due: '2027-02-29' },
    { due: '2028-04-31' },
    { due: '03/01/28' },
    { due: null },
    { due: undefined },
    { due: '2028-02-29', start: '2028-03-01' },
    { owner: 'self' },
    { baseline: [] },
    { hours: 2 },
    { reason: '   ' },
  ]) {
    const args = { ...patch, ...invalid }
    await assert.rejects(call(args))
    assert.ok((await rpc(tool, args, writable.access_token)).error)
  }
  assert.match((await call({ ...patch, due: '2028-02-21' })).error, /Start/)
  assert.equal((await rpc('activity')).length, 0)
  const result = await call(patch)
  assert.deepEqual(result.task, { ...own, due: patch.due })
  assert.equal(result.revision, 1)
  assert.deepEqual(result.dependency_conflicts, [{ predecessor: 'mine', successor: 'next', type: 'FS' }])
  assert.match((await call(patch)).error, /Board changed/)
  assert.equal((await call({ ...patch, revision: 1 })).unchanged, true)
  const [event] = await rpc('activity')
  assert.deepEqual(event.changes[0].before, own)
  assert.deepEqual(event.changes[0].after, result.task)
  assert.equal(event.reason, patch.reason)
  assert.equal(event.origin, 'chatgpt')
  const moved = await call({ ...patch, revision: 1, start: '2028-03-02', due: '2028-03-02' })
  assert.deepEqual(moved.dependency_conflicts.map((c) => c.type).sort(), ['FS', 'SS'])
  const board = await rpc('read', {}, writable.access_token)
  assert.deepEqual(
    board.tasks.find((t) => t.id === next.id),
    next,
  )
  await scope('team')
  const fixed = await call({
    ...patch,
    id: next.id,
    revision: 2,
    start: '2028-03-03',
    due: '2028-03-04',
  })
  assert.deepEqual(fixed.dependency_conflicts, [])
  assert.deepEqual(fixed.task.links, next.links)
  const startOnly = await call({
    id: other.id,
    reason: 'Align test start',
    revision: 3,
    start: '2028-02-27',
  })
  assert.equal(startOnly.task.due, other.due)
  assert.equal(startOnly.dependency_conflicts[0].type, 'SS')
  // Both finish-target links permit equality, even when the successor starts earlier.
  await db.exec(`update slate_private.tasks set body=jsonb_set(body,'{links,0,type}',
    case id when 'next' then '"FF"'::jsonb else '"SF"'::jsonb end) where id in ('other','next')`)
  const aligned = await call({ ...patch, revision: 4, start: '2028-03-01', due: '2028-03-04' })
  assert.deepEqual(aligned.dependency_conflicts, [])
  const late = await call({ ...patch, revision: 5, start: '2028-03-02', due: '2028-03-05' })
  assert.deepEqual(late.dependency_conflicts.map((c) => c.type).sort(), ['FF', 'SF'])
  await scope('off')
  assert.equal(await find(), undefined)
  await assert.rejects(call({ ...patch, revision: 6 }))
  const initial = await grant(true, 'mine')
  const refreshed = await rpc('refresh', { client: 'chatgpt' }, initial.refresh_token)
  assert.equal((await rpc('check', {}, refreshed.access_token)).schedule, 'mine')
})

test('agent respects date locks, automatic links, permission boundaries and atomic history', async (t) => {
  const { db, rpc } = await setup()
  t.after(() => db.close())
  const client = { client: 'claude', challenge: 'z'.repeat(43) }
  const { code } = await rpc('authorize', { ...client, write: true, schedule: 'mine' })
  const { access_token } = await rpc('exchange', client, code)
  const schedule = (revision, id, due) =>
    rpc('reschedule_task', { id, revision, due, reason: 'Supplier delay' }, access_token)
  const read = () => rpc('read', {}, access_token)
  const fixture = [
    { id: 'A', due: '2028-01-02' },
    { id: 'B', start: '2028-01-03', due: '2028-01-05', links: [{ id: 'A', type: 'FS', push: true }] },
    { id: 'C', owner: 'other', due: '2028-01-05', links: [{ id: 'B', type: 'FF', push: true }] },
    { id: 'D', datesLocked: true, due: '2028-01-06', links: [{ id: 'C', type: 'FS', push: true }] },
    { id: 'E', status: 'done', due: '2028-01-06', links: [{ id: 'A', type: 'FS', push: true }] },
  ]
  for (const item of fixture) {
    const task = { status: 'todo', owner: 'self', title: item.id, ...item }
    await db.query('insert into slate_private.tasks values ($1,1,$2)', [item.id, JSON.stringify(task)])
  }
  const mine = await schedule(0, 'A', '2028-01-04')
  assert.deepEqual(mine.shifted_tasks, [{ id: 'B', start: '2028-01-05', due: '2028-01-07' }])
  assert.equal(mine.dependency_conflicts[0].successor, 'C')
  await rpc('set_schedule', { id: (await rpc('list'))[0].id, schedule: 'team' })
  const result = await schedule(1, 'A', '2028-01-09')
  assert.deepEqual(result.shifted_tasks.map((t) => t.id).sort(), ['B', 'C'])
  assert.deepEqual(result.dependency_conflicts.map((c) => c.successor).sort(), ['D', 'E'])
  const board = await read()
  assert.equal(board.revision, 2)
  assert.deepEqual(
    board.tasks.map((t) => t.due),
    ['2028-01-09', '2028-01-12', '2028-01-12', '2028-01-06', '2028-01-06'],
  )
  assert.match((await schedule(2, 'D', '2028-01-19')).error, /locked/)
  assert.match((await schedule(2, 'C', '2028-01-10')).error, /dependency/)
  assert.deepEqual((await read()).tasks, board.tasks)
  const history = await rpc('activity')
  assert.equal(history.length, 2)
  assert.equal(history[0].changes.length, 3)
  assert.equal(history[0].changes.find((c) => c.id === 'B').before.due, '2028-01-07')
})
