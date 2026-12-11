import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adjustDifficulty, simplifyDifficulty } from '../server/session/difficulty.ts'
import type { Assessment, Difficulty } from '../shared/contracts.ts'
function sequence(items: Assessment[]) {
  let state: {difficulty:Difficulty;streak:number}={difficulty:'standard',streak:0}
  for(const item of items) state=adjustDifficulty(state.difficulty,state.streak,item)
  return state
}
test('交错回答不按累计净分升档',()=>assert.deepEqual(sequence(['correct','correct','incorrect','correct','correct']),{difficulty:'standard',streak:2}))
test('unclear不计分也不清零，三次有效正确升档',()=>assert.deepEqual(sequence(['correct','correct','unclear','correct']),{difficulty:'harder',streak:0}))
test('三次连续错误降档并归零',()=>assert.deepEqual(sequence(['incorrect','incorrect','incorrect']),{difficulty:'simpler',streak:0}))
test('最高最低档仍清计数',()=>{
  assert.deepEqual(adjustDifficulty('harder',2,'correct'),{difficulty:'harder',streak:0})
  assert.deepEqual(adjustDifficulty('simpler',-2,'incorrect'),{difficulty:'simpler',streak:0})
})
test('提示逐档简化且不越界',()=>assert.deepEqual(['harder','standard','simpler'].map(x=>simplifyDifficulty(x as Difficulty)),['standard','simpler','simpler']))
