import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createState, applyEvent } from '../server/session/state.ts'
import { toSnapshot } from '../server/session/snapshot.ts'
const input={requestId:'e74f8bf2-79e9-4ea0-bff0-033f87f76010',goalType:'reading' as const,goalText:'Read a story',taskId:'reading-01',confidenceBefore:3,studentRef:'stu-test'}
const at='2026-12-11T00:00:00.000Z'
const later='2026-12-11T00:02:00.000Z'
function state(){return createState(input,{sessionId:'a74f8bf2-79e9-4ea0-bff0-033f87f76010',now:at,maxTurns:2})}
test('创建标准难度独立计数，并保持服务层版本契约',()=>{
  const s=state();assert.equal(s.phase,'chat');assert.equal(s.difficulty,'standard');assert.equal(s.streak,0);assert.equal(s.version,1);assert.equal(s.chatStartedAt,at)
})
test('开场与对话纯函数不改变输入，不隐式推进版本',()=>{
  const s=state();const opened=applyEvent(s,{type:'opening',text:'What can you see?',source:'fallback'},at)
  assert.equal(s.turns.length,0);assert.equal(opened.turns.length,1)
  const next=applyEvent(opened,{type:'turn',studentText:'I see Leo',text:'What did Leo notice?',assessment:'correct',source:'model'},later)
  assert.equal(next.turns.length,3);assert.equal(next.streak,1);assert.equal(next.version,1)
})
test('轮次上限含提示按钮，达到后转反思并固定结束时间',()=>{
  let s=state()
  s=applyEvent(s,{type:'simplify'},at);assert.equal(s.difficulty,'simpler');assert.equal(s.streak,0)
  for(let i=0;i<2;i++)s=applyEvent(s,{type:'turn',studentText:i?'A park':"I don't understand.",text:'Where can you look?',assessment:'unclear',source:'fallback'},later)
  assert.equal(s.phase,'reflection');assert.equal(s.chatEndedAt,later)
  assert.throws(()=>applyEvent(s,{type:'turn',studentText:'x',text:'Why?',assessment:'correct',source:'model'},later),{code:'INVALID_PHASE'})
})
test('反思必须按题号提交，三题后等后测，record排除反思用时且稳定',()=>{
  let s=applyEvent(state(),{type:'end'},later)
  assert.throws(()=>applyEvent(s,{type:'reflection',questionIndex:1,answer:'x'},later),{code:'REFLECTION_INDEX_CONFLICT'})
  assert.throws(()=>applyEvent(s,{type:'finish',confidenceAfter:4},later),{code:'INVALID_PHASE'})
  for(let i=0;i<3;i++)s=applyEvent(s,{type:'reflection',questionIndex:i,answer:i?'':'Reading'},later)
  assert.equal(s.phase,'reflection');assert.equal(s.record,null)
  s=applyEvent(s,{type:'finish',confidenceAfter:4},'2026-12-11T00:10:00.000Z')
  assert.equal(s.phase,'done');assert.equal(s.record?.duration,2);assert.equal(s.record?.confidenceAfter,4)
  assert.equal(toSnapshot(s,'2026-12-11T01:00:00.000Z').phase,'done');assert.equal(s.record?.duration,2)
})
test('无档案record使用自己的sessionId',()=>{
  let s=createState({...input,studentRef:null},{sessionId:'a74f8bf2-79e9-4ea0-bff0-033f87f76010',now:at})
  s=applyEvent(s,{type:'end'},later);for(let i=0;i<3;i++)s=applyEvent(s,{type:'reflection',questionIndex:i,answer:''},later)
  s=applyEvent(s,{type:'finish',confidenceAfter:1},later);assert.equal(s.record?.studentId,s.sessionId)
})
test('快照白名单不泄露评分、草稿、回执，计时不推进版本',()=>{
  let s=state();s=applyEvent(s,{type:'opening',text:'What can you see?',source:'fallback',guard:{at,source:'fallback',reasons:['secret']}},at)
  const snap=toSnapshot(s,'2026-12-11T00:21:00.000Z')
  assert.equal(snap.timeCapReached,true);assert.equal(snap.source,'fallback');assert.equal(snap.version,1)
  for(const key of ['streak','guardLog','receipts','record','creationPayloadHash'])assert.equal(key in snap,false)
  assert.equal('assessment' in snap.turns[0],false)
})
