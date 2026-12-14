export const ok = async () => ({ ok: true })

export type FixtureMethods = Record<string, (...args: any[]) => any>

export const unsupported = (name: string) =>
    Promise.reject(new Error(`Gallery fixture not configured: ${name}`))
