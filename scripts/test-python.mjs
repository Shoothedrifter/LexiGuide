import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { findPython } from './start.mjs'

const python = findPython()
if (!existsSync(python) && !process.env.LEXIGUIDE_PYTHON) {
  console.error('请先运行 uv sync --frozen --python 3.11 安装 Python 后端环境')
  process.exitCode = 1
} else {
  const child = spawn(python, ['-m', 'pytest', '-q', ...process.argv.slice(2)], { stdio: 'inherit' })
  const interrupt = () => child.kill('SIGINT')
  const terminate = () => child.kill('SIGTERM')
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', terminate)
  child.once('error', () => { console.error('无法运行 Python 后端测试'); process.exitCode = 1 })
  child.once('exit', code => {
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', terminate)
    process.exitCode = code ?? 1
  })
}
