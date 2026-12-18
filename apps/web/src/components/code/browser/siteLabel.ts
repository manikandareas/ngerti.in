export function siteLabel(address?: string) {
  if (!address || !URL.canParse(address)) return

  return new URL(address).host.replace(/^www\./i, '') || undefined
}
