import mdx from '@astrojs/mdx'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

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

export default defineConfig({
  integrations: [react(), mdx(), gallery],
  vite: { plugins: [tailwindcss()] },
})
