import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writingReadyForReview } from '../src/lib/writing-tasks.ts'

test('个人作文进入反馈和作品架时，八个词达标，多余空白不能补足字数', () => {
  const text = '  We  watched\na small boat come home.  '
  assert.equal(writingReadyForReview({ text }, false), false)
  assert.equal(writingReadyForReview({ text: text + 'Today.' }, false), true)
})

test('短邮件独立检查主题和正文，允许少于八个词', () => {
  const text = 'See you there!'
  assert.equal(writingReadyForReview({ text }, true), false)
  assert.equal(writingReadyForReview({ text, subject: '  ' }, true), false)
  assert.equal(writingReadyForReview({ text: '\n', subject: 'Seed swap' }, true), false)
  assert.equal(writingReadyForReview({ text, subject: 'Seed swap' }, true), true)
})
