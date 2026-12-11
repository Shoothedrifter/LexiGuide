/** 用普通 JS 检查版本，低版本不必先解析 TypeScript。 */
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 18)) {
  console.error('LexiGuide 需要 Node 22.18 或更新版本')
  process.exitCode = 1
} else {
  try { await (await import('../server/index.ts')).main() }
  catch (error) {
    console.error(error.message)
    if (process.connected && process.send) { try { process.send({ type: 'lexiguide:startup-error' }, () => {}) } catch { /* 父启动器可能正在关闭 */ } }
    process.exitCode = 1
  }
}
