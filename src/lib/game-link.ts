// Check the address locally. Never load a page, follow a redirect or interpret embed markup.
const activities = new Map<string, RegExp>([
  ['wordwall.net', /^\/resource\/\d+(?:\/[a-z0-9-]+){0,3}\/?$/i],
  ['learningapps.org', /^\/view\d+\/?$/],
  ['h5p.org', /^\/node\/\d+\/?$/],
  ['view.genially.com', /^\/[a-f0-9]{24}(?:\/[a-z0-9-]+)?\/?$/i],
  ['kahoot.it', /^\/challenge\/[a-z0-9-]+\/?$/i],
  ['play.blooket.com', /^\/play\/[a-z0-9-]+\/?$/i],
])

export function gameLink(value: string): string | null {
  const address = value.trim()
  if (!/^https:\/\//i.test(address) || /[<>"'\\\s]/.test(address)) return null
  try {
    const url = new URL(address)
    if (url.port || url.username || url.password || !activities.get(url.hostname)?.test(url.pathname)) return null
    return url.origin + url.pathname
  } catch { return null }
}
