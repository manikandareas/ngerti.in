export const repository = 'https://github.com/manikandareas/ngerti.in'
export const workspace = 'https://demo.ngerti.in'
export const guides = repository + '/blob/main/apps/docs'
export const selfHosting = guides + '/self-hosting/install.mdx'
// PUBLIC_API_URL points a local build at a local server (bun run dev:api).
export const waitlist = (import.meta.env.PUBLIC_API_URL ?? workspace) + '/waitlist'
