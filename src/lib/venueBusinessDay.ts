export const defaultVenueTimeZone = 'Asia/Kolkata'
const calendars = new Map<string, Intl.DateTimeFormat>()

export function venueBusinessDay(date = new Date(), timeZone = defaultVenueTimeZone): string {
  let calendar = calendars.get(timeZone)
  if (!calendar) {
    calendar = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    })
    calendars.set(timeZone, calendar)
  }
  return calendar.format(date)
}
