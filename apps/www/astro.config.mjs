import { writeFile } from 'node:fs/promises'
import mdx from '@astrojs/mdx'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'
import docs from '../docs/docs.json' with { type: 'json' }

// Email drafts at /gallery/emails, only while developing.
const gallery = {
  name: 'gallery',
  hooks: {
    'astro:config:setup': ({ command, injectRoute }) => {
      if (command === 'dev')
        injectRoute({ pattern: '/gallery/emails', entrypoint: './src/gallery/emails.astro' })
    },
  },
}

const docsRedirects = {
  name: 'docs-redirects',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const rules = docs.redirects.flatMap(({ source, destination }) => [
        `/docs${source} /docs${destination}/ 301`,
        `/docs${source}/ /docs${destination}/ 301`,
      ])
      await writeFile(new URL('_redirects', dir), rules.join('\n') + '\n')
    },
  },
}

export default defineConfig({
  integrations: [react(), mdx(), gallery, docsRedirects],
  vite: { plugins: [tailwindcss()] },
})
