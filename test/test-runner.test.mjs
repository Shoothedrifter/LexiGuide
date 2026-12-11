import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectTests, runTests } from '../scripts/test.mjs'
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'lexiguide-runner-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir}
test('显式递归收集两类测试，忽略普通文件并排序',async t=>{
  const dir=await fixture(t);await mkdir(join(dir,'nested'))
  await writeFile(join(dir,'one.test.ts'),'');await writeFile(join(dir,'nested','two.test.mjs'),'');await writeFile(join(dir,'ignore.ts'),'')
  assert.deepEqual(await collectTests(dir),[join(dir,'nested','two.test.mjs'),join(dir,'one.test.ts')])
})
test('两类测试通过时返回0，失败退出码保留',async t=>{
  const dir=await fixture(t)
  const good=join(dir,'good.test.ts'),bad=join(dir,'bad.test.mjs')
  await writeFile(good,"import {test} from 'node:test'; const value:number=1; test('passes',()=>{if(value!==1)throw new Error('bad')})")
  await writeFile(bad,"import {test} from 'node:test'; test('fails',()=>{throw new Error('expected')})")
  assert.equal(await runTests([good],{stdio:'pipe'}),0)
  assert.equal(await runTests([bad],{stdio:'pipe'}),1)
  await assert.rejects(runTests([],{stdio:'pipe'}),/没有/)
})
