import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStickers } from '../lib/stickers.js'
import { ToolError } from '../lib/errors.js'

let root
let src
test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'qq-stickers-'))
  src = join(root, 'src.png')
  writeFileSync(src, 'png-bytes')
})
test.afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

test('add：复制文件进库，写入索引，描述空时填「没写描述」', () => {
  const dir = join(root, 'stickers')
  const lib = createStickers({ dir, limit: 5 })
  const added = lib.add(src, '  狗头  ')
  assert.equal(added.count, 1)
  const [item] = lib.list()
  assert.equal(item.description, '狗头')
  assert.ok(existsSync(item.file))
  const emptyDesc = lib.add(src, '   ')
  assert.equal(emptyDesc.count, 2)
  const blank = lib.list().find((x) => x.id === emptyDesc.id)
  assert.ok(blank, '新增的表情包应能按 id 找到')
  assert.equal(blank.description, '没写描述')
})

test('limit：满了显式拒绝，不悄悄替换旧的', () => {
  const lib = createStickers({ dir: join(root, 'st'), limit: 2 })
  lib.add(src, 'a')
  lib.add(src, 'b')
  assert.throws(() => lib.add(src, 'c'), (error) => error instanceof ToolError && /表情包库已满（2\/2）/.test(error.message))
  assert.equal(lib.list().length, 2)
})

test('pick：按编号、id、描述关键词查找', () => {
  const lib = createStickers({ dir: join(root, 'st'), limit: 5 })
  lib.add(src, '第一张')
  lib.add(src, '第二张猫猫')
  assert.equal(lib.pick('1')?.description, '第二张猫猫')
  assert.equal(lib.pick('猫猫')?.description, '第二张猫猫')
  assert.equal(lib.pick('不存在'), undefined)
  assert.equal(lib.pick('   '), undefined)
})

test('note：改描述并落盘；找不到显式报错', () => {
  const dir = join(root, 'st')
  const lib = createStickers({ dir, limit: 5 })
  lib.add(src, '旧描述')
  lib.note('1', '新描述')
  const reloaded = createStickers({ dir, limit: 5 })
  assert.equal(reloaded.list()[0].description, '新描述')
  assert.throws(() => lib.note('猫', 'x'), ToolError)
})

test('remove：删索引条目，并删除文件', () => {
  const dir = join(root, 'st')
  const lib = createStickers({ dir, limit: 5 })
  const { id } = lib.add(src, '待删')
  const file = lib.list()[0].file
  lib.remove(id)
  assert.equal(lib.list().length, 0)
  assert.equal(existsSync(file), false)
})

test('索引文件损坏：显式抛错，不当成空库', () => {
  const dir = join(root, 'st')
  createStickers({ dir, limit: 5 })
  writeFileSync(join(dir, 'index.json'), '{ not json')
  assert.throws(() => createStickers({ dir, limit: 5 }), /表情包索引损坏/)
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ nope: 1 }))
  assert.throws(() => createStickers({ dir, limit: 5 }), /缺 items 数组/)
})

test('落盘格式：索引是合法 JSON，包含 items', () => {
  const dir = join(root, 'st')
  const lib = createStickers({ dir, limit: 5 })
  lib.add(src, 'x')
  const parsed = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
  assert.equal(parsed.items.length, 1)
})
