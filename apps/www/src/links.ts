export const repository = 'https://github.com/manikandareas/ngerti.in'
export const workspace = 'https://app.ngerti.in'
export const support = 'vitoandareas15@gmail.com'
export const guides = repository + '/blob/main/apps/docs'
export const selfHosting = guides + '/self-hosting/install.mdx'
// Local previews must never enroll test addresses in the hosted waitlist.
const api = import.meta.env.PUBLIC_API_URL || (import.meta.env.DEV ? 'http://127.0.0.1:8332' : workspace)
export const waitlist = api.replace(/\/$/, '') + '/waitlist'
