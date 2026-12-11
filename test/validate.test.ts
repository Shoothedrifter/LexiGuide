import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateMessage } from '../server/tutor/validate.ts'

test('校验接受简单英文，缩写、引号和英文撇号不误计句子', () => {
  for (const text of ['Take your time. What do you think?', 'What does "lost" suggest?', "Let's try. What would Leo do?", 'Mr. Lee is here. What might he feel?']) assert.equal(validateMessage(text).ok, true, text)
})
test('拒绝格式违规、协议残留、非英文和重复文本', () => {
  for (const text of ['', ' ', 'What? Why?', 'What? Keep trying.', 'Try one sentence.', 'One. Two. Three. What?', 'What do 你好 mean?', 'What 🙂?', '**What** do you think?', '# What do you think?', '- What do you think?', 'What do you think? EVAL: {"correct": true}', 'What do you think?\nNext', 'What' + ' a'.repeat(20) + '?']) assert.equal(validateMessage(text).ok, false, text)
  assert.equal(validateMessage('What do you think?', 'What do you think?').ok, false)
})
test('20词通过，21词与401字符拒绝', () => {
  assert.equal(validateMessage('What ' + 'a '.repeat(18) + 'now?').ok, true)
  assert.equal(validateMessage('What ' + 'a '.repeat(19) + 'now?').ok, false)
  assert.equal(validateMessage('W'.repeat(400) + '?').ok, false)
})
