import type { StaffAttendance } from '../types'
import { csvCell } from './inventoryReconciliation'

export function dailyTimesheetCsv(attendance: readonly StaffAttendance[], date: string): string {
  const header = 'Staff ID,Date,Status,Check-in,Check-out,Recorded minutes'
  const rows = attendance.filter(record => record.date === date).map(record => {
    const start = Date.parse(record.checkIn ?? '')
    const end = Date.parse(record.checkOut ?? '')
    const minutes = record.status === 'Present' && end >= start ? (end - start) / 60000 : null
    return [record.staffId, record.date, record.status, record.checkIn, record.checkOut, minutes]
      .map(csvCell).join(',')
  })
  return [header, ...rows].join('\r\n') + '\r\n'
}
