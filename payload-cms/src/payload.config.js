// @ts-check
import dns from 'node:dns'
if (typeof dns?.setDefaultResultOrder === 'function') {
  dns.setDefaultResultOrder('ipv4first')
}
import path from 'path'
import { fileURLToPath } from 'url'
import { buildConfig } from 'payload'
import { mongooseAdapter } from '@payloadcms/db-mongodb'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { s3Storage } from '@payloadcms/storage-s3'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { openapi, swaggerUI } from 'payload-oapi'
import sharp from 'sharp'

import { Users } from './collections/Users.js'
import { Media } from './collections/Media.js'
import { Projects } from './collections/Projects.js'
import { Skills } from './collections/Skills.js'
import { SkillCategories } from './collections/SkillCategories.js'
import { Education } from './collections/Education.js'
import { Profile } from './globals/Profile.js'
import { ensurePostgresSchema } from './lib/autoInitPostgres.js'
import { ensureS3Bucket } from './lib/autoInitS3.js'
import {
  handleGetStatus,
  handleTestBucket,
  handleTransferBucket,
  handleDownloadZip,
  handleUploadZip,
  handlePresignUpload,
  handleUnpackUploadedZip,
  handleExportDb,
  handleImportDb,
  handleTestDatabase,
  handleDirectMigrateDb,
} from './endpoints/migration.js'
import { s3ClientUploadCustomizer } from './endpoints/s3ClientUpload.js'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const isProduction = process.env.NODE_ENV === 'production'
const isSwaggerEnabled = process.env.ENABLE_SWAGGER
  ? process.env.ENABLE_SWAGGER === 'true'
  : !isProduction

/**
 * @param {string} level
 * @param {typeof console.log} fn
 */
const createLog =
  (level, fn) =>
  /**
   * @param {object | string} objOrMsg
   * @param {string} [msg]
   */
  (objOrMsg, msg) => {
    if (typeof objOrMsg === 'string') {
      fn(JSON.stringify({ level, msg: objOrMsg }))
    } else {
      fn(JSON.stringify({ level, ...objOrMsg, msg: msg ?? (/** @type {{ msg?: string }} */ (objOrMsg)).msg }))
    }
  }

const appLogger = /** @type {any} */ ({
  level: process.env.PAYLOAD_LOG_LEVEL || 'info',
  trace: createLog('trace', console.debug),
  debug: createLog('debug', console.debug),
  info: createLog('info', console.log),
  warn: createLog('warn', console.warn),
  error: createLog('error', console.error),
  fatal: createLog('fatal', console.error),
  silent: () => {},
})
const rawSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/$/, '')
const siteUrl = rawSiteUrl && !/^https?:\/\//i.test(rawSiteUrl) ? `https://${rawSiteUrl}` : rawSiteUrl

const localDevDomains = isProduction
  ? []
  : [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:4321',
      'http://127.0.0.1:4321',
    ]

const trustedDomains = Array.from(
  new Set(
    [
      ...localDevDomains,
      siteUrl,
    ].filter(Boolean)
  )
)

/**
 * Resolves storage collection overrides based on FULL_RESTRICTION and public storage URLs.
 * Extracts nested ternaries into clear, readable branches.
 * @returns {any}
 */
function getMediaStorageConfig() {
  /** @param {any} [args] */
  const generateProxyURL = (args) => {
    const filename = args?.filename || ''
    const prefix = args?.prefix
    const key = prefix ? `${prefix}/${filename}` : filename
    return `/my-portfolio/${key}`
  }

  if (process.env.FULL_RESTRICTION === 'true') {
    return {
      generateFileURL: generateProxyURL,
    }
  }

  if (process.env.R2_PUBLIC_URL) {
    const base = process.env.R2_PUBLIC_URL.replace(/\/$/, '')
    return {
      disablePayloadAccessControl: true,
      /** @param {any} [args] */
      generateFileURL: (args) => {
        const filename = args?.filename || ''
        const prefix = args?.prefix
        const key = prefix ? `${prefix}/${filename}` : filename
        return `${base}/${key}`
      },
    }
  }

  const s3PublicUrl = process.env.S3_PUBLIC_URL
  if (s3PublicUrl && !s3PublicUrl.includes('localhost:9000') && !s3PublicUrl.includes('s3:9000')) {
    const base = s3PublicUrl.replace(/\/$/, '')
    return {
      disablePayloadAccessControl: true,
      /** @param {any} [args] */
      generateFileURL: (args) => {
        const filename = args?.filename || ''
        const prefix = args?.prefix
        const key = prefix ? `${prefix}/${filename}` : filename
        return `${base}/${key}`
      },
    }
  }

  return {
    generateFileURL: generateProxyURL,
  }
}

export default buildConfig({
  sharp,
  serverURL: siteUrl || undefined,
  cors: trustedDomains.length > 0 ? trustedDomains : '*',
  csrf: trustedDomains,
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
    components: {
      afterNavLinks: [
        '@/components/admin/MigrationNavLink#MigrationNavLink',
        '@/components/admin/ApiDocsNavLink#ApiDocsNavLink',
      ],
      views: {
        migration: {
          Component: '@/components/admin/MigrationAdminView#MigrationAdminView',
          path: '/migration',
          meta: {
            title: 'Migration & Backup Center',
          },
        },
      },
    },
  },
  collections: [Users, Media, Projects, Skills, SkillCategories, Education],
  globals: [Profile],
  email: () => ({
    name: 'console',
    defaultFromAddress: 'noreply@localhost',
    defaultFromName: 'Portfolio Admin',
    sendEmail: async (message) => {
      if (process.env.NODE_ENV !== 'production') {
        const urlMatch = typeof message.html === 'string' ? message.html.match(/https?:\/\/[^\s"'>]+/i) : null
        const resetLink = urlMatch ? urlMatch[0] : null

        console.log('\n======================================================')
        console.log('📧 [PAYLOAD EMAIL - CONSOLE ADAPTER] (DEV ONLY)')
        console.log(`👤 To:      ${message.to}`)
        console.log(`📋 Subject: ${message.subject}`)
        if (resetLink) {
          console.log(`🔗 Reset Link: ${resetLink}`)
        }
        console.log('======================================================\n')
      }
      return Promise.resolve()
    },
  }),
  endpoints: [
    { path: '/migration/status', method: 'get', handler: handleGetStatus },
    { path: '/migration/test-bucket', method: 'post', handler: handleTestBucket },
    { path: '/migration/transfer-bucket', method: 'post', handler: handleTransferBucket },
    { path: '/migration/download-zip', method: 'get', handler: handleDownloadZip },
    { path: '/migration/upload-zip', method: 'post', handler: handleUploadZip },
    { path: '/migration/presign-upload', method: 'post', handler: handlePresignUpload },
    { path: '/migration/unpack-zip', method: 'post', handler: handleUnpackUploadedZip },
    { path: '/migration/export-db', method: 'get', handler: handleExportDb },
    { path: '/migration/import-db', method: 'post', handler: handleImportDb },
    { path: '/migration/test-db', method: 'post', handler: handleTestDatabase },
    { path: '/migration/direct-migrate-db', method: 'post', handler: handleDirectMigrateDb },
  ],
  onInit: async (payload) => {
    await ensureS3Bucket()

    if (process.env.NODE_ENV === 'production' && process.env.PAYLOAD_SECRET === 'your-random-strong-secret-key-min-32-chars') {
      console.warn('⚠️ [SECURITY WARNING] PAYLOAD_SECRET is using the default placeholder value. Change it immediately in your .env file to secure your deployment!')
    }

    if (process.env.NODE_ENV === 'development') {
      try {
        const { totalDocs } = await payload.find({
          collection: 'skill-categories',
          limit: 1,
        })
        if (totalDocs === 0) {
          const defaults = [
            { name: 'Front-end', slug: 'front-end', sortOrder: 1 },
            { name: 'Back-end', slug: 'back-end', sortOrder: 2 },
            { name: 'Framework', slug: 'framework', sortOrder: 3 },
            { name: 'Language', slug: 'language', sortOrder: 4 },
            { name: 'Database', slug: 'database', sortOrder: 5 },
            { name: 'Auth/Services', slug: 'auth-services', sortOrder: 6 },
            { name: 'Tools', slug: 'tools', sortOrder: 7 },
          ]
          for (const item of defaults) {
            await payload.create({
              collection: 'skill-categories',
              data: item,
            })
          }
        }
      } catch (/** @type {any} */ err) {
        console.warn('Skill categories auto-seed skipped:', err?.message || err)
      }
    }
  },
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: (() => {
    const dbUrl = (process.env.DATABASE_URL || process.env.MONGODB_URI || '').trim()
    const isPostgres = dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://')

    if (isPostgres) {
      const isLocal = dbUrl.includes('sslmode=disable') || dbUrl.includes('@postgres:')
      const allowInsecureSSL = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'false' || dbUrl.includes('sslmode=no-verify')
      const adapterObj = postgresAdapter({
        pool: {
          connectionString: dbUrl,
          ...(isLocal ? {} : { ssl: { rejectUnauthorized: !allowInsecureSSL } }),
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis: 30000,
          max: 10,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10000,
        },
        push: false,
      })

      const origInit = adapterObj.init
      adapterObj.init = function ({ payload }) {
        const adapter = origInit({ payload })
        const origConnect = adapter.connect
        adapter.connect = async function (options) {
          await ensurePostgresSchema(dbUrl)
          const maxRetries = 3
          for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
              return await origConnect.call(this, options)
            } catch (/** @type {any} */ err) {
              const errMsg =
                (Array.isArray(err?.errors) ? err.errors.map((/** @type {any} */ e) => e?.message).filter(Boolean).join('; ') : null) ||
                err?.message ||
                String(err)
              if (attempt < maxRetries) {
                console.warn(
                  `⚠️ [Postgres Connection] Attempt ${attempt}/${maxRetries} failed (${errMsg}). Retrying in ${attempt * 1500}ms...`
                )
                await new Promise((resolve) => setTimeout(resolve, attempt * 1500))
              } else {
                throw new Error(`Error: cannot connect to Postgres: ${errMsg}`)
              }
            }
          }
        }
        return adapter
      }

      return adapterObj
    }

    return mongooseAdapter({
      url: dbUrl || 'mongodb://127.0.0.1:27017/portfolio',
    })
  })(),
  logger: isProduction ? appLogger : undefined,
  plugins: [
    s3Storage({
      collections: {
        media: getMediaStorageConfig(),
      },
      clientUploads: true,
      bucket: process.env.S3_BUCKET || process.env.R2_BUCKET || 'my-portfolio',
      enabled: Boolean(process.env.S3_BUCKET || process.env.R2_BUCKET),
      config: {
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID || '',
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || process.env.R2_SECRET_ACCESS_KEY || '',
        },
        region: process.env.S3_REGION || process.env.R2_REGION || 'auto',
        ...(process.env.S3_ENDPOINT || process.env.R2_ENDPOINT
          ? { endpoint: process.env.S3_ENDPOINT || process.env.R2_ENDPOINT }
          : {}),
        forcePathStyle: (process.env.S3_ENDPOINT || process.env.R2_ENDPOINT)
          ? process.env.S3_FORCE_PATH_STYLE !== 'false'
          : process.env.S3_FORCE_PATH_STYLE === 'true',
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      },
    }),
    s3ClientUploadCustomizer(),
    openapi({
      openapiVersion: '3.0',
      metadata: {
        title: 'Portfolio API',
        version: '1.0.0',
        description: 'Interactive API documentation for Portfolio CMS',
      },
      filters: {
        hideInternalCollections: true,
      },
      enabled: isSwaggerEnabled,
    }),
    swaggerUI({
      docsUrl: '/docs',
      enabled: isSwaggerEnabled,
    }),
  ],
})
