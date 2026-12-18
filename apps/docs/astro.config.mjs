// @ts-check
import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'
import { fileURLToPath } from 'node:url'
import starlightChangelogs, {
  makeChangelogsSidebarLinks,
} from 'starlight-changelogs'
import starlightLinksValidator from 'starlight-links-validator'
import starlightLlmsTxt from 'starlight-llms-txt'
import starlightSidebarTopics from 'starlight-sidebar-topics'
import { availableLocales } from './locales.mjs'

const locales = availableLocales()
const translated = Object.keys(locales).filter((key) => key !== 'root')

/**
 * Changelog pages come from a plugin, so topics find them by path. Cover
 * each page at the root and under every translated locale.
 * @param {string} base
 */
const changelogPaths = (base) =>
  ['', ...translated.map((key) => `/${key}`)].flatMap((prefix) => [
    `${prefix}/${base}`,
    `${prefix}/${base}/**/*`,
  ])

export default defineConfig({
  site: 'https://wildbeast.guide',
  redirects: {
    '/guides/getting-started/': '/self-hosting/getting-started/',
    '/guides/configuration/': '/self-hosting/configuration/',
    '/guides/redis/': '/self-hosting/redis/',
    '/guides/running-in-production/': '/self-hosting/running-in-production/',
    '/guides/troubleshooting/': '/self-hosting/troubleshooting/',
    '/scaling/clustering/': '/self-hosting/clustering/',
    '/scaling/resharding/': '/self-hosting/resharding/',
    '/observability/telemetry/': '/self-hosting/telemetry/',
    '/observability/metrics/': '/self-hosting/metrics/',
    '/observability/dashboards/': '/self-hosting/dashboards/',
    '/development/tagscript-internals/': '/tagscript/internals/',
  },
  vite: {
    resolve: {
      alias: {
        '@thesharks/tagscript/web': fileURLToPath(
          new URL('../../packages/tagscript/src/web.ts', import.meta.url),
        ),
        '@thesharks/tagscript/recheck': fileURLToPath(
          new URL('../../packages/tagscript/src/recheck.ts', import.meta.url),
        ),
      },
    },
  },
  integrations: [
    starlight({
      plugins: [
        // Fails the build on a broken internal link or anchor. Untranslated
        // pages fall back to English, so links to them are fine. Once
        // translations are present, problems are only reported: a mistake
        // made on Crowdin can't be fixed in git and mustn't block a deploy.
        starlightLinksValidator({
          errorOnFallbackPages: false,
          // A translated page linking to /using/... instead of
          // /nl/using/... drops the reader back into English.
          errorOnInconsistentLocale: true,
          failOnError: translated.length === 0,
        }),
        starlightChangelogs(),
        // Markdown copies of the docs for coding assistants, with one set
        // per audience so a TagScript question doesn't load the bot's docs.
        starlightLlmsTxt({
          projectName: 'WildBeast',
          description:
            'WildBeast is a self-hostable Discord bot with slash commands and custom tags. Two parts are published as standalone npm packages: @thesharks/tagscript, a templating language for user-authored messages, and @thesharks/analytics, an OpenTelemetry and Sentry setup for Node.js services.',
          // Emit the Markdown source as written. Rendering to HTML and
          // converting back loses headings and paragraph breaks on this
          // site, and the source keeps the playground's templates readable.
          rawContent: true,
          customSets: [
            {
              label: 'TagScript',
              description:
                'the TagScript language, its built-in tags, and embedding @thesharks/tagscript in your own code',
              paths: ['tagscript/**'],
            },
            {
              label: 'Analytics',
              description:
                'setting up and using @thesharks/analytics for OpenTelemetry and Sentry',
              paths: ['analytics/**'],
            },
            {
              label: 'Self-hosting',
              description:
                'installing, configuring, scaling, and monitoring your own WildBeast instance',
              paths: ['self-hosting/**'],
            },
            {
              label: 'Using WildBeast',
              description: 'the slash commands the bot provides',
              paths: ['using/**'],
            },
          ],
        }),
        // One sidebar per audience: the bot, and each package that ships
        // on its own. The current page decides which sidebar shows.
        starlightSidebarTopics(
          [
            {
              id: 'wildbeast',
              label: 'WildBeast',
              icon: 'discord',
              link: '/using/commands/',
              items: [
                {
                  label: 'Using WildBeast',
                  items: [{ autogenerate: { directory: 'using' } }],
                },
                {
                  label: 'Self-hosting',
                  items: [{ autogenerate: { directory: 'self-hosting' } }],
                },
                {
                  label: 'Development',
                  items: [{ autogenerate: { directory: 'development' } }],
                },
                ...makeChangelogsSidebarLinks([
                  { type: 'all', base: 'changelog', label: 'Changelog' },
                ]),
              ],
            },
            {
              id: 'tagscript',
              label: 'TagScript',
              icon: 'seti:html',
              link: '/tagscript/overview/',
              items: [
                {
                  label: 'Writing tags',
                  items: [
                    'tagscript/overview',
                    'tagscript/tags',
                    'tagscript/cookbook',
                  ],
                },
                {
                  label: 'For developers',
                  items: ['tagscript/embedding', 'tagscript/internals'],
                },
                ...makeChangelogsSidebarLinks([
                  {
                    type: 'all',
                    base: 'tagscript/changelog',
                    label: 'Changelog',
                  },
                ]),
              ],
            },
            {
              id: 'analytics',
              label: 'Analytics',
              icon: 'seti:graphql',
              link: '/analytics/overview/',
              items: [
                {
                  label: 'Guides',
                  items: [{ autogenerate: { directory: 'analytics' } }],
                },
                ...makeChangelogsSidebarLinks([
                  {
                    type: 'all',
                    base: 'analytics/changelog',
                    label: 'Changelog',
                  },
                ]),
              ],
            },
          ],
          {
            // Version pages come from starlight-changelogs, not content
            // files, so tie each changelog to its topic by path.
            topics: {
              wildbeast: changelogPaths('changelog'),
              tagscript: changelogPaths('tagscript/changelog'),
              analytics: changelogPaths('analytics/changelog'),
            },
          },
        ),
      ],
      title: 'WildBeast',
      // English stays at the site root so existing URLs don't move.
      defaultLocale: 'root',
      locales,
      routeMiddleware: './src/routeData.ts',
      favicon: '/favicon.svg',
      head: [
        // Social card shown when a page is shared.
        {
          tag: 'meta',
          attrs: { property: 'og:image', content: 'https://wildbeast.guide/og.png' },
        },
        {
          tag: 'meta',
          attrs: { property: 'og:image:alt', content: 'WildBeast' },
        },
        {
          tag: 'meta',
          attrs: { name: 'twitter:card', content: 'summary_large_image' },
        },
      ],
      logo: {
        replacesTitle: true,
        light: './src/assets/logo-light.svg',
        dark: './src/assets/logo-dark.svg',
      },
      customCss: [
        // Parkinsans, the wordmark's typeface, for headings.
        '@fontsource-variable/parkinsans',
        './src/styles/custom.css',
      ],
      expressiveCode: {
        styleOverrides: {
          borderRadius: '0.5rem',
        },
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/TheSharks/WildBeast',
        },
        {
          icon: 'discord',
          label: 'Discord',
          href: 'https://discord.gg/wildbot',
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/TheSharks/WildBeast/edit/master/apps/docs/',
      },
    }),
  ],
})
