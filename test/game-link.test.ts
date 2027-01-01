import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gameLink } from '../src/lib/game-link.ts'

test('校外游戏只保留已知服务的活动路径，清除查询参数与片段', () => {
  assert.equal(gameLink('https://wordwall.net/resource/12345?student=private#token'), 'https://wordwall.net/resource/12345')
  assert.equal(gameLink('https://learningapps.org/view234'), 'https://learningapps.org/view234')
  assert.equal(gameLink('https://h5p.org/node/35'), 'https://h5p.org/node/35')
})

test('拒绝嵌入、用户信息、相似域名、非活动地址和非标准端口', () => {
  for (const url of ['<iframe src="https://wordwall.net/resource/12"></iframe>', 'javascript:void(0)',
    'https://wordwall.net.example.com/resource/1', 'http://wordwall.net/resource/12',
    'https://user@wordwall.net/resource/12', 'https://wordwall.net:4000/resource/12',
    'https://wordwall.net/login', 'https://h5p.org/node/12/edit', 'https://wordwall.net/resource/1%0a']) {
    assert.equal(gameLink(url), null)
  }
})
