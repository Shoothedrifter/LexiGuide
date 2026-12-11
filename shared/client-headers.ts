/** 此头只防跨站浏览器请求，不是鉴权秘密。 */
export const CLIENT_HEADER = 'X-LexiGuide-Client'
export const CLIENT_HEADER_VALUE = 'web'
export function clientHeaders(json = false): Record<string, string> {
  return { [CLIENT_HEADER]: CLIENT_HEADER_VALUE, ...(json ? { 'Content-Type': 'application/json' } : {}) }
}
