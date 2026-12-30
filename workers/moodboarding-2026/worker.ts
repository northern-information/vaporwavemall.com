// Serves a static page from KV to visitors who know the password. The content
// is private, so every path fails closed: no valid session, no bytes.

export interface Env {
  CONTENT: KVNamespace
  ATTEMPTS: RateLimit
  PASSWORD?: string
}

const BASE = '/moodboarding-2026'
const COOKIE = 'mb26'
const SESSION_SECONDS = 60 * 60 * 24 * 30

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webp: 'image/webp',
}

const HEADERS = {
  'x-robots-tag': 'noindex, nofollow',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
}

const encoder = new TextEncoder()

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
}

const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')

// Compares MACs of both values, so timing says nothing about the values.
async function matches(secret: string, a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([hmac(secret, a), hmac(secret, b)])
  let difference = 0
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i]
  return difference === 0
}

// Signed with the password, so changing the password ends every session.
const sign = async (password: string, expires: number) =>
  hex(await hmac(password, `session:${expires}`))

async function hasSession(request: Request, password: string): Promise<boolean> {
  const cookie = request.headers.get('cookie') ?? ''
  const value = cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([0-9a-f]{64})(?:;|$)`))
  if (!value) return false
  const expires = Number(value[1])
  if (expires * 1000 <= Date.now()) return false
  return matches(password, value[2], await sign(password, expires))
}

function loginPage(status: number, message = ''): Response {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Password Required</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-content:center;padding:16px;background:#fff000;color:#111;color-scheme:light;font:16px/1.5 "Helvetica Neue",Arial,sans-serif}
form{width:min(420px,calc(100vw - 32px))}
h1{margin:0 0 24px;font-size:clamp(34px,9vw,52px);line-height:1;letter-spacing:-.03em}
label{display:block;font-weight:700;margin-bottom:6px}
.row{display:flex}
input,button{height:50px;border:3px solid #111;border-radius:0;font:inherit;padding:0 14px}
input{flex:1;min-width:0;background:#fff;color:#111}
button{background:#111;color:#fff;font-weight:700;cursor:pointer}
:focus-visible{outline:3px solid #1b1bff;outline-offset:2px}
p{margin:12px 0 0;font-weight:700}
</style>
</head>
<body>
<form method="post" action="${BASE}/">
<h1>Members only</h1>
<label for="password">Password</label>
<div class="row"><input id="password" name="password" type="password" autocomplete="current-password" required autofocus${message ? ' aria-describedby="error" aria-invalid="true"' : ''}><button>Enter</button></div>
${message ? `<p id="error" role="alert">${message}</p>` : ''}
</form>
</body>
</html>`
  return new Response(html, {
    status,
    headers: { ...HEADERS, 'content-type': TYPES.html, 'cache-control': 'no-store' },
  })
}

const plain = (status: number, body: string, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: { ...HEADERS, 'content-type': 'text/plain', 'cache-control': 'no-store', ...extra },
  })

async function login(request: Request, env: Env, password: string): Promise<Response> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const { success } = await env.ATTEMPTS.limit({ key: ip })
  if (!success) return loginPage(429, 'Too many tries. Wait a minute and try again.')

  let attempt: unknown
  try {
    attempt = (await request.formData()).get('password')
  } catch {
    return loginPage(400, 'Something went wrong. Try again.')
  }
  if (typeof attempt !== 'string' || !(await matches(password, attempt, password))) {
    return loginPage(401, 'That password is not right.')
  }

  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS
  return plain(303, '', {
    location: `${BASE}/`,
    'set-cookie': `${COOKIE}=${expires}.${await sign(password, expires)}; Path=${BASE}; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.PASSWORD) return plain(503, 'Not configured')

    const { pathname } = new URL(request.url)
    if (pathname === BASE) return plain(308, '', { location: `${BASE}/` })
    if (!pathname.startsWith(`${BASE}/`)) return plain(404, 'Not found')

    const name = pathname.slice(BASE.length + 1) || 'index.html'
    if (request.method === 'POST' && name === 'index.html') {
      return login(request, env, env.PASSWORD)
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return plain(405, 'Method not allowed', { allow: 'GET, HEAD, POST' })
    }

    if (!(await hasSession(request, env.PASSWORD))) {
      return name === 'index.html' ? loginPage(401) : plain(401, 'Password required')
    }

    const type = TYPES[name.split('.').pop() ?? '']
    const body = type ? await env.CONTENT.get(name, 'stream') : null
    if (!body) return plain(404, 'Not found')
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: {
        ...HEADERS,
        'content-type': type,
        // `private` keeps the shared edge cache from ever holding a copy.
        'cache-control': type === 'image/webp' ? 'private, max-age=86400' : 'private, no-cache',
      },
    })
  },
} satisfies ExportedHandler<Env>
