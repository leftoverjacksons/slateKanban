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
