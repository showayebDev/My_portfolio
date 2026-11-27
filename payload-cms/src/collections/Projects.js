// @ts-check
import { revalidateProject } from '../lib/revalidate.js'

/**
 * Extracts valid primitive document IDs from a Payload relationship array.
 * @param {unknown} items
 * @returns {Array<string | number>}
 */
function extractProjectIds(items) {
  if (!Array.isArray(items)) return []
  return items
    .map((item) => (typeof item === 'object' && item !== null ? /** @type {any} */ (item).id : item))
    .filter((id) => (typeof id === 'string' && id.length > 0) || typeof id === 'number')
}

/** @type {import('payload').CollectionConfig} */
export const Projects = {
  slug: 'projects',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', '_status', 'createdAt'],
  },
  defaultSort: '-createdAt',
  versions: {
    drafts: true,
  },
  access: {
    read: async ({ req }) => {
      if (req.user) return true

      /** @type {import('payload').Where} */
      const publishedConstraint = {
        _status: {
          equals: 'published',
        },
      }

      if (req.context?.skipProjectOrderFilter || !req.payload?.findGlobal) {
        return publishedConstraint
      }

      const prevSkip = req.context?.skipProjectOrderFilter
      req.context = req.context || {}
      req.context.skipProjectOrderFilter = true

      try {
        const profile = await req.payload.findGlobal({
          slug: 'profile',
          depth: 0,
          overrideAccess: true,
          req,
        })

        const orderedIds = Array.from(
          new Set([
            ...extractProjectIds(profile?.allProjectsOrder),
            ...extractProjectIds(profile?.featuredProjects),
          ])
        )

        if (orderedIds.length === 0) {
          return publishedConstraint
        }

        return {
          and: [
            publishedConstraint,
            {
              id: {
                in: orderedIds,
              },
            },
          ],
        }
      } catch (err) {
        req.payload.logger?.warn(
          { err },
          'Failed to load Profile project ordering in Projects.access.read'
        )
        return publishedConstraint
      } finally {
        if (prevSkip === undefined) {
          delete req.context.skipProjectOrderFilter
        } else {
          req.context.skipProjectOrderFilter = prevSkip
        }
      }
    },
  },
  hooks: {
    afterChange: [
      async ({ doc }) => {
        await revalidateProject(doc.slug || doc.name)
        return doc
      },
    ],
    afterDelete: [
      async ({ doc }) => {
        await revalidateProject(doc.slug || doc.name)
        return doc
      },
    ],
  },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Card & Overview',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'title',
                  type: 'text',
                  label: 'Project Title',
                  required: true,
                },
                {
                  name: 'slug',
                  type: 'text',
                  label: 'URL Slug / Name (e.g. thunderDM)',
                  required: true,
                  unique: true,
                },
              ],
            },
            {
              name: 'description',
              type: 'textarea',
              label: 'Short Description (shown on cards and sidebar)',
              required: true,
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'image',
                  type: 'upload',
                  relationTo: 'media',
                  label: 'Project Thumbnail / Icon Upload',
                },
                {
                  name: 'imageUrl',
                  type: 'text',
                  label: 'Image Fallback URL',
                },
              ],
            },

            {
              name: 'buttons',
              type: 'array',
              label: 'Action Buttons (e.g. GitHub, Marketplace, Live Demo)',
              fields: [
                {
                  name: 'name',
                  type: 'text',
                  label: 'Button Label',
                  required: true,
                },
                {
                  name: 'link',
                  type: 'text',
                  label: 'Target URL',
                  required: true,
                },
              ],
            },
          ],
        },
        {
          label: 'README / Documentation',
          fields: [
            {
              name: 'readmeContent',
              type: 'textarea',
              label: 'Full Markdown README / Documentation',
              admin: {
                components: {
                  Field: '@/components/admin/MarkdownEditor#MarkdownEditor',
                },
                description:
                  'Write complete markdown with headings (###), bullet points, code blocks (```go ... ```), tables, and links.',
              },
            },
          ],
        },
      ],
    },
  ],
}
