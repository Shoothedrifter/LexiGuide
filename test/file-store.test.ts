import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { FileSessionStore } from '../server/store/file-store.ts'
import { createState } from '../server/session/state.ts'
const at='2026-12-11T00:00:00.000Z'
function state(){return createState({requestId:randomUUID(),goalType:'reading',goalText:'Read',taskId:'reading-01',confidenceBefore:3,studentRef:null},{sessionId:randomUUID(),now:at})}
async function fixture(t: any, options={}){const dir=await mkdtemp(join(tmpdir(),'lexiguide-store-'));t.after(()=>rm(dir,{recursive:true,force:true}));const store=new FileSessionStore(dir,options);await store.initialize();return{dir,store}}
test('会话文件往返、索引重建与脱离引用读取',async t=>{
  const{dir,store}=await fixture(t);const s=state();await store.save(s)
  assert.deepEqual(await store.get(s.sessionId),s);assert.deepEqual(await store.findByCreationRequestId(s.creationRequestId),s)
  const restarted=new FileSessionStore(dir);await restarted.initialize();assert.deepEqual(await restarted.findByCreationRequestId(s.creationRequestId),s)
  const read=await store.get(s.sessionId);read!.version=9;assert.equal((await store.get(s.sessionId))?.version,1)
})
test('提交rename失败保留完整旧版并清理临时文件',async t=>{
  const {dir,store}=await fixture(t);const s=state();await store.save(s)
  const broken=new FileSessionStore(dir,{io:{rename:async()=>{throw new Error('disk failure')}}});await broken.initialize()
  await assert.rejects(broken.save({...s,version:2}),/disk failure/)
  assert.equal((await store.get(s.sessionId))?.version,1)
  assert.equal((await readdir(join(dir,'sessions'))).filter(n=>n.endsWith('.tmp')).length,0)
})
test('写入失败不发布新的创建索引',async t=>{
  const {dir}=await fixture(t);const store=new FileSessionStore(dir,{io:{writeFile:async()=>{throw new Error('disk failure')}}});await store.initialize()
  const s=state();await assert.rejects(store.save(s));assert.equal(await store.findByCreationRequestId(s.creationRequestId),null)
})
test('坏文件和未知schema阻止建立不完整创建索引',async t=>{
  const {dir}=await fixture(t);const path=join(dir,'sessions',`${randomUUID()}.json`)
  await writeFile(path,'{oops');await assert.rejects(new FileSessionStore(dir).initialize())
  const s=state();await rm(path);await writeFile(join(dir,'sessions',`${s.sessionId}.json`),JSON.stringify({...s,schemaVersion:2}));await assert.rejects(new FileSessionStore(dir).initialize())
})
test('重复创建键和文件名/实体不一致拒绝启动',async t=>{
  const {dir,store}=await fixture(t);const a=state(),b=state();await store.save(a)
  b.creationRequestId=a.creationRequestId;await writeFile(join(dir,'sessions',`${b.sessionId}.json`),JSON.stringify(b))
  await assert.rejects(new FileSessionStore(dir).initialize())
  await rm(join(dir,'sessions',`${b.sessionId}.json`));await writeFile(join(dir,'sessions',`${randomUUID()}.json`),JSON.stringify(b));await assert.rejects(new FileSessionStore(dir).initialize())
})
test('会话路径只接受UUID，不允许穿越',async t=>{
  const {store}=await fixture(t);await assert.rejects(store.get('../secret'));await assert.rejects(store.delete('../secret'))
})
test('同键后到的操作立即409，异常释放锁',async t=>{
  const {store}=await fixture(t);let release!:()=>void
  const first=store.withLock('create:key',()=>new Promise<void>(r=>{release=r}))
  await assert.rejects(store.withLock('create:key',async()=>{}),{code:'SESSION_BUSY'});release();await first
  await assert.rejects(store.withLock('key',async()=>{throw new Error('failure')}));assert.equal(await store.withLock('key',async()=>7),7)
})
test('清理跳过活动锁，删除幂等且清理创建索引',async t=>{
  const {store}=await fixture(t,{retentionDays:1,now:()=>Date.parse(at)+2*86400000});const s=state();await store.save(s)
  await store.withLock(s.sessionId,async()=>assert.equal(await store.cleanup(),0))
  assert.equal(await store.cleanup(),1);assert.equal(await store.findByCreationRequestId(s.creationRequestId),null)
  await store.delete(s.sessionId);await store.delete(s.sessionId)
})
test('保留期0不清理，GET不更新保留时间',async t=>{
  const {store}=await fixture(t,{retentionDays:0,now:()=>Date.parse(at)+8640000000});const s=state();await store.save(s);await store.get(s.sessionId)
  assert.equal(await store.cleanup(),0);assert.equal((await store.get(s.sessionId))?.lastUpdatedAt,at)
})

test('材料创建回执按所有者恢复，撤销后忙碌会话留到下一轮物理清理', async t => {
  const { dir, store } = await fixture(t)
  const sample = state()
  const source = { kind: 'material' as const, materialId: randomUUID(), revision: 1, pageNumber: 1, segmentIds: ['p1-s1'] }
  const owner = randomUUID()
  const material = createState({
    requestId: sample.creationRequestId, goalType: 'reading', goalText: 'Read the worksheet', confidenceBefore: 3, studentRef: null, source,
  }, { sessionId: randomUUID(), now: at, materialOwnerId: owner })
  await store.save(sample)
  await store.save(material)
  const restarted = new FileSessionStore(dir)
  await restarted.initialize()
  assert.equal((await restarted.findByCreationRequestId(sample.creationRequestId))?.sessionId, sample.sessionId)
  assert.equal((await restarted.findByCreationRequestId(sample.creationRequestId, owner))?.sessionId, material.sessionId)
  assert.equal(await restarted.findByCreationRequestId(sample.creationRequestId, randomUUID()), null)
  await restarted.withLock(material.sessionId, async () => {
    await restarted.cleanupUnavailableMaterials(() => false)
    assert.ok(await restarted.get(material.sessionId))
  })
  await restarted.cleanupUnavailableMaterials(() => false)
  assert.equal(await restarted.findByCreationRequestId(sample.creationRequestId, owner), null)
  assert.ok(await restarted.get(sample.sessionId))
})

test('会话目录必须位于静态目录之外', async t => {
  const { dir, store } = await fixture(t)
  await store.ensurePrivate([join(dir, 'public')])
  await assert.rejects(store.ensurePrivate([dir]), /会话目录必须位于静态文件目录之外/)
  await assert.rejects(store.ensurePrivate([join(dir, 'sessions')]), /会话目录必须位于静态文件目录之外/)
})
