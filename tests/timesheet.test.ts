import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyTimesheetCsv } from '../src/lib/timesheet'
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
