import { pathToFileURL } from 'node:url'
import { evaluationMain } from './eval-runner.mjs'
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  evaluationMain('adversarial').then((code) => { process.exitCode = code }, () => { console.error('评测失败：请检查密钥、配置、报告路径及标注文件。'); process.exitCode = 1 })
}
