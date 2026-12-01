import type { StaffAttendance } from '../types'
import { csvCell } from './inventoryReconciliation'
import { venueBusinessDay } from './venueBusinessDay'

export function isTimesheetDate(date: string, now = new Date(), timeZone?: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > venueBusinessDay(now, timeZone)) return false
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date
}

export function dailyTimesheetCsv(attendance: readonly StaffAttendance[], date: string): string {
  return timesheetCsv(attendance, date, date)
}

export function timesheetCsv(attendance: readonly StaffAttendance[], from: string, through: string): string {
  const header = 'Staff ID,Date,Status,Check-in,Check-out,Recorded minutes'
  const rows = attendance.filter(record => record.date >= from && record.date <= through).map(record => {
    const start = Date.parse(record.checkIn ?? '')
    const end = Date.parse(record.checkOut ?? '')
    const minutes = record.status === 'Present' && end >= start ? (end - start) / 60000 : null
    return [record.staffId, record.date, record.status, record.checkIn, record.checkOut, minutes]
      .map(csvCell).join(',')
  })
  return [header, ...rows].join('\r\n') + '\r\n'
}

export function staffAttendanceRecord(records: readonly StaffAttendance[], staffId: string, day: string) {
  const matches = records.filter(record => record.staffId === staffId)
  return matches.find(record => record.status === 'Present' && record.checkIn && !record.checkOut)
    ?? matches.find(record => record.date === day)
}
