import { readdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'

/** 显式收集，避免最低 Node 版本默认不发现 .test.ts。 */
export async function collectTests(directory) {
  const found = []
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name)
    if (item.isDirectory()) found.push(...await collectTests(path))
    else if (item.isFile() && /\.test\.(ts|mjs)$/.test(item.name)) found.push(resolve(path))
  }
  return found.sort()
}
export async function runTests(files, { stdio = 'inherit', timeout = 20000 } = {}) {
  if (!files.length) throw new Error('没有找到测试文件')
  return new Promise((resolveResult, reject) => {
    // 本入口自己也被测试时，不继承父测试进程的内部上下文。
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT
    const child = spawn(process.execPath, ['--test', `--test-timeout=${timeout}`, '--test-reporter=spec', ...files], { stdio, env })
    // pipe 模式用于测试本入口，不让未读取输出撑满管道。
    child.stdout?.resume()
    child.stderr?.resume()
    const interrupt = () => child.kill('SIGINT')
    const terminate = () => child.kill('SIGTERM')
    process.once('SIGINT', interrupt)
    process.once('SIGTERM', terminate)
    const clear = () => { process.off('SIGINT', interrupt); process.off('SIGTERM', terminate) }
    child.once('error', error => { clear(); reject(error) })
    child.once('exit', (code) => { clear(); resolveResult(code ?? 1) })
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.exitCode = await runTests(await collectTests(resolve('test'))) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
