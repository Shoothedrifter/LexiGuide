import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../server/config.ts'
test('配置默认允许无密钥模板模式，并区分开发静态目录', () => {
  const config = loadConfig({}) as any
  assert.equal(config.port, 3001)
  assert.equal(config.turnTimeoutMs, 30000)
  assert.equal(config.apiKey, undefined)
  assert.equal(config.mode, 'production')
  assert.equal((loadConfig({ NODE_ENV: 'development' }) as any).staticDir, undefined)
})
for (const env of [ {PORT:'NaN'}, {PORT:'-1'}, {PORT:'65536'}, {UPSTREAM:'ftp://example.com'}, {UPSTREAM:'not-a-url'}, {TURN_TIMEOUT_MS:'2000'}, {TURN_TIMEOUT_MS:'40001'}, {SESSION_CAP_MINUTES:'0'}, {SESSION_RETENTION_DAYS:'-1'}, {MAX_TURNS:'1.5'}, {TRUST_PROXY:'yes'} ]) {
  test(`配置拒绝非法参数 ${JSON.stringify(env)}`, () => assert.throws(() => loadConfig(env)))
}
test('配置接受测试端口、关闭保留清理和代理选项', () => {
  const config = loadConfig({PORT:'0',SESSION_RETENTION_DAYS:'0',TRUST_PROXY:'1'}) as any
  assert.equal(config.port, 0)
  assert.equal(config.retentionDays, 0)
  assert.equal(config.trustProxy, true)
})
