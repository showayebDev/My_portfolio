import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { resolveS3CorsOrigins } from './autoInitS3.js'

describe('resolveS3CorsOrigins', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    delete process.env.S3_CORS_ORIGINS
    delete process.env.R2_CORS_ORIGINS
    delete process.env.CORS_ORIGINS
    delete process.env.NEXT_PUBLIC_SITE_URL
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('normalizes NEXT_PUBLIC_SITE_URL and removes trailing slash in production', () => {
    process.env.NODE_ENV = 'production'
    process.env.NEXT_PUBLIC_SITE_URL = 'https://payload-cms.showayeb.dev/'

    expect(resolveS3CorsOrigins()).toEqual(['https://payload-cms.showayeb.dev'])
  })

  it('parses comma-separated S3_CORS_ORIGINS and deduplicates with NEXT_PUBLIC_SITE_URL', () => {
    process.env.NODE_ENV = 'production'
    process.env.NEXT_PUBLIC_SITE_URL = 'https://payload-cms.showayeb.dev/'
    process.env.S3_CORS_ORIGINS =
      'https://payload-cms.showayeb.dev, https://showayeb.dev/, http://localhost:3000'

    expect(resolveS3CorsOrigins()).toEqual([
      'https://payload-cms.showayeb.dev',
      'https://showayeb.dev',
      'http://localhost:3000',
    ])
  })

  it('includes local development origins when NODE_ENV is not production', () => {
    process.env.NODE_ENV = 'development'
    process.env.NEXT_PUBLIC_SITE_URL = 'https://payload-cms.showayeb.dev/'

    expect(resolveS3CorsOrigins()).toEqual([
      'https://payload-cms.showayeb.dev',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:4321',
      'http://127.0.0.1:4321',
    ])
  })
})
