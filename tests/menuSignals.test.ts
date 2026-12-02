import assert from 'node:assert/strict'
import test from 'node:test'
import { menuVolumeSignal } from '../src/lib/menuSignals'

test('menu recommendations require strong volume changes and no excluded lines', () => {
  assert.equal(menuVolumeSignal(20, 28, 0), 'review_supply')
  assert.equal(menuVolumeSignal(20, 12, 0), 'review_availability')
  assert.equal(menuVolumeSignal(20, 13, 0), null)
  assert.equal(menuVolumeSignal(19, 0, 0), null)
  assert.equal(menuVolumeSignal(20, 0, 1), null)
  assert.equal(menuVolumeSignal(20, -1, 0), null)
})
