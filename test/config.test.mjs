import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DEFAULTS, resolveConfig } from '../lib/config.js'

const HOME = join('/tmp', 'qq-send-home')

test('配置缺失或不是对象：显式报错，不套默认值', () => {
  assert.throws(() => resolveConfig(undefined, HOME), /插件配置缺失或不是对象/)
  assert.throws(() => resolveConfig(null, HOME), /插件配置缺失或不是对象/)
  assert.throws(() => resolveConfig('x', HOME), /插件配置缺失或不是对象/)
  assert.throws(() => resolveConfig([], HOME), /插件配置缺失或不是对象/)
})

test('空对象：字段未写时使用文档化的默认值，dataDir 落在家目录下', () => {
  const cfg = resolveConfig({}, HOME)
  assert.equal(cfg.psPath, DEFAULTS.psPath)
  assert.equal(cfg.uiTimeoutMs, 30_000)
  assert.equal(cfg.ttsUrl, '')
  assert.equal(cfg.dataDir, join(HOME, 'data'))
})

test('字段类型错误：抛错，不换成默认值', () => {
  assert.throws(() => resolveConfig({ uiTimeoutMs: '30000' }, HOME), /uiTimeoutMs 应为 number/)
  assert.throws(() => resolveConfig({ ttsUrl: 1 }, HOME), /ttsUrl 应为 string/)
})

test('数值越界：抛错', () => {
  assert.throws(() => resolveConfig({ ttsMaxChars: 0 }, HOME), /ttsMaxChars 应在 1~2000/)
  assert.throws(() => resolveConfig({ stickerLimit: 501 }, HOME), /stickerLimit 应在 1~500/)
  assert.throws(() => resolveConfig({ uiTimeoutMs: 10 }, HOME), /uiTimeoutMs 应在/)
})

test('ttsUrl：空串合法（未配置），其余必须是 http/https 的合法 URL', () => {
  assert.equal(resolveConfig({ ttsUrl: '' }, HOME).ttsUrl, '')
  assert.equal(resolveConfig({ ttsUrl: 'http://127.0.0.1:9000' }, HOME).ttsUrl, 'http://127.0.0.1:9000')
  assert.throws(() => resolveConfig({ ttsUrl: 'not a url' }, HOME), /不是合法的 URL/)
  assert.throws(() => resolveConfig({ ttsUrl: 'ftp://host/x' }, HOME), /只接受 http\/https/)
})

test('dataDir 显式给了就用显式的值', () => {
  assert.equal(resolveConfig({ dataDir: 'D:/qq-send-data' }, HOME).dataDir, 'D:/qq-send-data')
})
