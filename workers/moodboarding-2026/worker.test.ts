import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { type Env } from './worker'

const URL_BASE = 'https://vaporwavemall.test/moodboarding-2026/'
const PASSWORD = 'test-password'
const FILES: Record<string, string> = { 'index.html': 'SECRET PAGE', 'data.json': '{}', 'm01.webp': 'img' }

const makeEnv = (over: Partial<Env> = {}) =>
  ({
    PASSWORD,
    CONTENT: { get: vi.fn(async (name: string) => FILES[name] ?? null) },
    ATTEMPTS: { limit: vi.fn(async () => ({ success: true })) },
    ...over,
  }) as unknown as Env

const get = (path = '', cookie = '', env = makeEnv(), method = 'GET') =>
  worker.fetch(new Request(URL_BASE + path, { method, headers: cookie ? { cookie } : {} }), env)

const post = (password: string, env = makeEnv()) =>
  worker.fetch(
    new Request(URL_BASE, { method: 'POST', body: new URLSearchParams({ password }) }),
    env
  )

const session = async (env = makeEnv()) =>
  (await post(PASSWORD, env)).headers.get('set-cookie')!.split(';')[0]

afterEach(() => vi.useRealTimers())

describe('moodboarding-2026 gate', () => {
  it.each(['', 'index.html', 'data.json', 'm01.webp', 'nope.webp'])(
    'never reads content for "%s" without a session',
    async (path) => {
      const env = makeEnv()
      const res = await get(path, '', env)
      expect(res.status).toBe(401)
      expect(await res.text()).not.toContain('SECRET')
      expect(env.CONTENT.get).not.toHaveBeenCalled()
    }
  )

  it('rejects a wrong password without a cookie', async () => {
    for (const attempt of ['', 'TEST-PASSWORD', 'test-password ']) {
      const res = await post(attempt)
      expect(res.status).toBe(401)
      expect(res.headers.get('set-cookie')).toBeNull()
    }
  })

  it('sets a locked-down cookie and serves content once signed in', async () => {
    const res = await post(PASSWORD)
    expect(res.status).toBe(303)
    const cookie = res.headers.get('set-cookie')!
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/moodboarding-2026']) {
      expect(cookie).toContain(flag)
    }
    expect(cookie).not.toContain(PASSWORD)

    const page = await get('', cookie.split(';')[0])
    expect(page.status).toBe(200)
    expect(await page.text()).toBe('SECRET PAGE')
    expect(page.headers.get('cache-control')).toContain('private')
    expect(page.headers.get('x-robots-tag')).toContain('noindex')
    const image = await get('m01.webp', cookie.split(';')[0])
    expect(image.headers.get('content-type')).toBe('image/webp')
    expect(image.headers.get('cache-control')).toContain('private')
  })

  it('rejects forged, extended and expired sessions', async () => {
    const cookie = await session()
    const [expires, signature] = cookie.split('=')[1].split('.')
    expect((await get('', `mb26=${expires}.${'0'.repeat(64)}`)).status).toBe(401)
    expect((await get('', `mb26=${Number(expires) + 1}.${signature}`)).status).toBe(401)
    vi.useFakeTimers({ now: (Number(expires) + 1) * 1000 })
    expect((await get('', cookie)).status).toBe(401)
  })

  it('ends sessions when the password changes', async () => {
    const cookie = await session()
    expect((await get('', cookie, makeEnv({ PASSWORD: 'new' }))).status).toBe(401)
  })

  it('stops checking passwords once rate limited', async () => {
    const env = makeEnv({ ATTEMPTS: { limit: async () => ({ success: false }) } as never })
    const res = await post(PASSWORD, env)
    expect(res.status).toBe(429)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('fails closed when no password is configured', async () => {
    expect((await get('', '', makeEnv({ PASSWORD: undefined }))).status).toBe(503)
    expect((await post('', makeEnv({ PASSWORD: '' }))).status).toBe(503)
  })

  it('handles unknown files, methods and neighbouring paths', async () => {
    const cookie = await session()
    expect((await get('nope.webp', cookie)).status).toBe(404)
    expect((await get('', cookie, makeEnv(), 'DELETE')).status).toBe(405)
    const bare = await worker.fetch(new Request(URL_BASE.slice(0, -1)), makeEnv())
    expect(bare.status).toBe(308)
    const near = await worker.fetch(new Request(URL_BASE.slice(0, -1) + 'x'), makeEnv())
    expect(near.status).toBe(404)
  })
})
