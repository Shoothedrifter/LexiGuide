/** 此头只防跨站浏览器请求，不是鉴权秘密。 */
export const CLIENT_HEADER = 'X-LexiGuide-Client'
export const CLIENT_HEADER_VALUE = 'web'
// Bound only while this tab displays a school workspace. A cookie can change in another tab.
let workspaceOwner: string | undefined
export function bindWorkspaceOwner(owner: string) {
  workspaceOwner = owner
  return () => { workspaceOwner = undefined }
}

export function clientHeaders(json = false, owner: string | null | undefined = workspaceOwner): Record<string, string> {
  return { [CLIENT_HEADER]: CLIENT_HEADER_VALUE,
    ...(owner ? { 'X-LexiGuide-Owner': owner } : {}),
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  }
}
