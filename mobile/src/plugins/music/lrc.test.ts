import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activeLyricIndex, formatTime, parseLrc } from './lrc.ts'

test('parseLrc parses single and multi-timestamp lines in chronological order', () => {
  const sample = [
    '[ti:勇气]',
    '[00:01.50]终于做了这个决定',
    '[00:10.00][01:20.25]爱真的需要勇气',
    '[00:05.20]别人怎么说我不理',
    '[00:15.00]   ',
  ].join('\n')
  const parsed = parseLrc(sample)
  assert.equal(parsed.length, 4)
  assert.deepEqual(parsed[0], { time: 1.5, text: '终于做了这个决定' })
  assert.deepEqual(parsed[1], { time: 5.2, text: '别人怎么说我不理' })
  assert.deepEqual(parsed[2], { time: 10, text: '爱真的需要勇气' })
  assert.deepEqual(parsed[3], { time: 80.25, text: '爱真的需要勇气' })
})

test('activeLyricIndex locates current active lyric line accurately', () => {
  const lines = parseLrc('[00:02.00]A\n[00:06.00]B\n[00:12.00]C')
  assert.equal(activeLyricIndex(lines, 0.5), -1)
  assert.equal(activeLyricIndex(lines, 2.0), 0)
  assert.equal(activeLyricIndex(lines, 5.5), 0)
  assert.equal(activeLyricIndex(lines, 6.1), 1)
  assert.equal(activeLyricIndex(lines, 25.0), 2)
})

test('formatTime formats seconds cleanly', () => {
  assert.equal(formatTime(0), '0:00')
  assert.equal(formatTime(65.9), '1:05')
  assert.equal(formatTime(239.3), '3:59')
  assert.equal(formatTime(null), '0:00')
})
