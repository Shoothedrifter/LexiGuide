import { test } from 'node:test'
import assert from 'node:assert/strict'
import { payloadHash, findReceipt } from '../server/store/receipts.ts'
import { createState } from '../server/session/state.ts'
const rid='e74f8bf2-79e9-4ea0-bff0-033f87f76010'
test('规范摘要不受键顺序影响，同时保留数组顺序和操作区别',()=>{
  assert.equal(payloadHash({a:1,b:{x:'y',z:2}}),payloadHash({b:{z:2,x:'y'},a:1}))
  assert.notEqual(payloadHash({operation:'end'}),payloadHash({operation:'finish'}))
  assert.notEqual(payloadHash([1,2]),payloadHash([2,1]))
  assert.throws(()=>payloadHash({bad:undefined}))
})
test('回执先匹配请求id，再验证动作和业务载荷',()=>{
  const s=createState({requestId:rid,goalType:'reading',goalText:'Read',taskId:'reading-01',confidenceBefore:3,studentRef:null},{sessionId:rid,now:'2026-12-11T00:00:00.000Z'})
  s.receipts.push({requestId:rid,operation:'end',payloadHash:'hash',committedVersion:2,at:s.lastUpdatedAt})
  assert.equal(findReceipt(s,rid,'end','hash')?.committedVersion,2)
  assert.equal(findReceipt(s,'other','end','hash'),null)
  assert.throws(()=>findReceipt(s,rid,'end','new'),{code:'IDEMPOTENCY_CONFLICT'})
  assert.throws(()=>findReceipt(s,rid,'finish','hash'),{code:'IDEMPOTENCY_CONFLICT'})
})
