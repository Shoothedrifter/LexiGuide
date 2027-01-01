// Older releases have unmarked browser data. Never mount recovery hooks over
// those records in a demo, or let the regular app recover a demo's requests.
const marker = 'lexiguide.wadeDemo'
const preferences = new Set([marker, 'lexiguide.settings', 'lexiguide.reading.language'])

export function allowBrowserData(demo: boolean) {
  try {
    const stores = [localStorage, sessionStorage]
    for (const storage of stores) {
      if ((storage.getItem(marker) === '1') === demo) continue
      if (Object.keys(storage).some(key => key.startsWith('lexiguide.') && !preferences.has(key))) return false
    }
    for (const storage of stores) {
      if (demo) storage.setItem(marker, '1')
      else if (storage.getItem(marker)) storage.removeItem(marker)
    }
    return true
  } catch {
    return false
  }
}
