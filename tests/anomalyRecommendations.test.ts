import assert from 'node:assert/strict'
import test from 'node:test'
import { recommendCoverReview } from '../src/lib/anomalyRecommendations'

test('operational review steps require recorded evidence and match the direction of change', () => {
  const evidence = { baseline: 20, observed: 30, threshold: 5, sampleCount: 8 }
  assert.match(recommendCoverReview(evidence)?.steps.join(' ') ?? '', /events or group bookings/)
  assert.match(recommendCoverReview({ ...evidence, observed: 10 })?.steps.join(' ') ?? '', /cancellations/)
  assert.equal(recommendCoverReview({ ...evidence, observed: 25 }), null)
  assert.equal(recommendCoverReview({ ...evidence, sampleCount: 7 }), null)
  assert.equal(recommendCoverReview({ ...evidence, threshold: undefined }), null)
})
