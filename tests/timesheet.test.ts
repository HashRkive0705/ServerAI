import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyTimesheetCsv, isTimesheetDate } from '../src/lib/timesheet'
import { venueBusinessDay } from '../src/lib/venueBusinessDay'
import type { StaffAttendance } from '../src/types'

test('daily timesheets export recorded minutes and leave open or invalid shifts blank', () => {
  const record: StaffAttendance = {
    id: 'sample', restaurantId: 'venue', staffId: '=staff', date: '2026-12-02',
    checkIn: '2026-12-02T10:00:00Z', checkOut: '2026-12-02T11:30:00Z',
    status: 'Present', markedBy: null, notes: 'private note'
  }
  const csv = dailyTimesheetCsv([
    record, { ...record, staffId: 'open', checkOut: null },
    { ...record, staffId: 'invalid', checkOut: '2026-12-02T09:00:00Z' },
    { ...record, staffId: 'other-date', date: '2026-12-03' }
  ], record.date)
  const rows = csv.trimEnd().split('\r\n')
  assert.equal(rows.length, 4)
  assert.match(rows[1], /^"'=staff".*,90$/)
  assert.ok(rows[2].endsWith(','))
  assert.ok(rows[3].endsWith(','))
  assert.doesNotMatch(csv, /private note/)
})

test('timesheet business dates follow the venue calendar across UTC day boundaries', () => {
  const now = new Date('2026-12-01T18:30:00Z')
  assert.equal(venueBusinessDay(now), '2026-12-02')
  assert.equal(venueBusinessDay(new Date(now.valueOf() - 1)), '2026-12-01')
  assert.equal(isTimesheetDate('2026-12-02', now), true)
  assert.equal(isTimesheetDate('2026-12-03', now), false)
  assert.equal(isTimesheetDate('2026-02-30', now), false)
})
