import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanTextForTts, ttsPreviewOf } from './tts-text.ts'

test('cleanTextForTts strips code blocks, tables, images, and bare URLs while keeping prose and inline code', () => {
  const md = [
    '## 排查结果',
    '已经定位到 `mobile-bridge.mjs` 的问题，详情看 [说明文档](https://example.com/doc) 和 https://example.com/raw 。',
    '```ts',
    'const secret = "do-not-read";',
    'console.log(secret);',
    '```',
    '| 指标 | 耗时 |',
    '|---|---|',
    '| 旧版 | 15s |',
    '| 新版 | 0.6s |',
    '![截图](https://example.com/a.png)',
    '- 第一点：首帧很快',
    '- 第二点：整段连续播放',
  ].join('\n')

  const out = cleanTextForTts(md)
  assert.ok(out.includes('排查结果'))
  assert.ok(out.includes('mobile-bridge.mjs'))
  assert.ok(out.includes('说明文档'))
  assert.ok(!out.includes('do-not-read'))
  assert.ok(!out.includes('https://'))
  assert.ok(!out.includes('指标'))
  assert.ok(!out.includes('截图'))
  assert.ok(out.includes('第一点：首帧很快。第二点：整段连续播放'))
})

test('cleanTextForTts returns empty string for code-only or punctuation-only messages', () => {
  assert.equal(cleanTextForTts('```js\n1 + 1\n```'), '')
  assert.equal(cleanTextForTts('   \n  https://example.com  '), '')
})

test('cleanTextForTts truncates long text cleanly at sentence boundary with suffix', () => {
  const longText = '这是一句用于测试超长文本截断的完整句子。'.repeat(120)
  const out = cleanTextForTts(longText, 120)
  assert.ok(out.endsWith('，后面还有，先播到这里。'))
  assert.ok([...out].length <= 140)
})

test('ttsPreviewOf shortens text with ellipsis', () => {
  assert.equal(ttsPreviewOf('你好世界', 10), '你好世界')
  assert.equal(ttsPreviewOf('一二三四五六七八九十', 5), '一二三四五…')
})
