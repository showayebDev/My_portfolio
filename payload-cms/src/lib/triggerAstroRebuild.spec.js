import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { triggerAstroRebuild } from './triggerAstroRebuild.js'
import { revalidateAll, revalidateProject } from './revalidate.js'

describe('triggerAstroRebuild & revalidate hooks', () => {
  const originalEnv = { ...process.env }
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    delete process.env.CLOUDFLARE_DEPLOY_HOOK_URL
    delete process.env.ASTRO_REBUILD_WEBHOOK_URL
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('awaits POST to CLOUDFLARE_DEPLOY_HOOK_URL immediately without setTimeout delay', async () => {
    process.env.CLOUDFLARE_DEPLOY_HOOK_URL = '  https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/test-uuid  '
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    })
    globalThis.fetch = fetchMock

    await triggerAstroRebuild('test update')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/test-uuid',
      expect.objectContaining({
        method: 'POST',
        signal: expect.any(AbortSignal),
      })
    )
  })

  it('revalidateAll and revalidateProject await webhook trigger before resolving', async () => {
    process.env.CLOUDFLARE_DEPLOY_HOOK_URL = 'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/test-uuid'
    let completed = false
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20))
      completed = true
      return { ok: true, status: 200, json: async () => ({ success: true }) }
    })

    await revalidateAll()
    expect(completed).toBe(true)

    completed = false
    await revalidateProject('demo-project')
    expect(completed).toBe(true)
  })

  it('does not throw if the webhook request fails', async () => {
    process.env.CLOUDFLARE_DEPLOY_HOOK_URL = 'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/test-uuid'
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network timeout'))

    await expect(triggerAstroRebuild('failure case')).resolves.toBeUndefined()
    expect(warnSpy).toHaveBeenCalled()
  })
})
