import { describe, it, expect, vi } from 'vitest'
import { Projects } from './Projects.js'

describe('Projects collection read access', () => {
  const readAccess = Projects.access.read

  it('allows full read access for authenticated admin users', async () => {
    const findGlobal = vi.fn()
    const result = await readAccess({
      req: {
        user: { id: 1, email: 'admin@example.com' },
        payload: { findGlobal },
      },
    })

    expect(result).toBe(true)
    expect(findGlobal).not.toHaveBeenCalled()
  })

  it('restricts public reads to published projects listed in Profile project ordering', async () => {
    const findGlobal = vi.fn().mockResolvedValue({
      featuredProjects: [1, 2],
      allProjectsOrder: [1, 2, 3, { id: 4 }],
    })

    const req = {
      user: null,
      context: {},
      payload: { findGlobal },
    }

    const result = await readAccess({ req })

    expect(findGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'profile',
        depth: 0,
        overrideAccess: true,
        req,
      })
    )
    expect(result).toEqual({
      and: [
        { _status: { equals: 'published' } },
        { id: { in: [1, 2, 3, 4] } },
      ],
    })
    expect(req.context.skipProjectOrderFilter).toBeUndefined()
  })

  it('falls back to all published projects when both ordering lists are empty', async () => {
    const findGlobal = vi.fn().mockResolvedValue({
      featuredProjects: [],
      allProjectsOrder: [],
    })

    const result = await readAccess({
      req: {
        user: null,
        context: {},
        payload: { findGlobal },
      },
    })

    expect(result).toEqual({
      _status: { equals: 'published' },
    })
  })

  it('falls back to published-only constraint if fetching Profile fails', async () => {
    const warn = vi.fn()
    const findGlobal = vi.fn().mockRejectedValue(new Error('DB error'))

    const result = await readAccess({
      req: {
        user: null,
        context: {},
        payload: { findGlobal, logger: { warn } },
      },
    })

    expect(warn).toHaveBeenCalled()
    expect(result).toEqual({
      _status: { equals: 'published' },
    })
  })
})
