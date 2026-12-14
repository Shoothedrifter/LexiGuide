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

test('开发模式默认启用 localhost 材料入口，生产模式须配置来源', () => {
  assert.equal(loadConfig({ NODE_ENV: 'development' }).materialOrigin, 'http://localhost:5273')
  assert.equal(loadConfig({}).materialOrigin, undefined)
  assert.equal(loadConfig({ NODE_ENV: 'development', MATERIAL_ORIGIN: 'http://127.0.0.1:8080/' }).materialOrigin, 'http://127.0.0.1:8080')
  assert.throws(() => loadConfig({ MATERIAL_ORIGIN: 'http://example.com' }), /MATERIAL_ORIGIN/)
})

test('上传材料的外部模型调用须单独启用', () => {
  assert.equal(loadConfig({ SILICONFLOW_API_KEY: 'ordinary-tutor-test' }).allowMaterialModel, false)
  assert.equal(loadConfig({ MATERIAL_MODEL_ENABLED: '1' }).allowMaterialModel, true)
  assert.throws(() => loadConfig({ MATERIAL_MODEL_ENABLED: 'yes' }), /MATERIAL_MODEL_ENABLED/)
})

test('硅基流动默认有导师备用且可独立覆盖判定模型，其他上游须显式指定池', () => {
  const defaults = loadConfig({})
  assert.equal(defaults.tutorModel, 'Qwen/Qwen3.8-27B')
  assert.deepEqual(defaults.tutorFallbackModels, ['deepseek-ai/DeepSeek-V4.1-Flash'])
  assert.equal(defaults.judgeModel, 'deepseek-ai/DeepSeek-V4.1-Flash')
  assert.deepEqual(defaults.judgeFallbackModels, [])
  assert.deepEqual(loadConfig({ UPSTREAM: 'http://localhost:9000' }).tutorFallbackModels, [])
  const override = loadConfig({
    TUTOR_MODEL: 'first', TUTOR_FALLBACK_MODELS: 'second, second, first', JUDGE_FALLBACK_MODELS: 'backup',
    MATERIAL_TUTOR_FALLBACK_MODELS: '', MODEL_ATTEMPT_TIMEOUT_MS: '2000',
  })
  assert.deepEqual(override.tutorFallbackModels, ['second'])
  assert.deepEqual(override.judgeFallbackModels, ['backup'])
  assert.deepEqual(override.materialTutorFallbackModels, [])
  assert.equal(override.modelAttemptTimeoutMs, 2000)
  assert.throws(() => loadConfig({ TUTOR_FALLBACK_MODELS: 'a,,b' }), /TUTOR_FALLBACK_MODELS/)
  assert.throws(() => loadConfig({ MODEL_ATTEMPT_TIMEOUT_MS: '0' }), /MODEL_ATTEMPT_TIMEOUT_MS/)
})
