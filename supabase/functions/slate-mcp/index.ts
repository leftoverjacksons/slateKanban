import { handler } from './server.ts'

const url = Deno.env.get('SUPABASE_URL')! + '/rest/v1/rpc/slate_mcp'
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

Deno.serve(
  handler(async (op, secret, args) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, secret, args }),
    })
    if (!response.ok) throw Error('Broker unavailable')
    return response.json()
  }),
)
