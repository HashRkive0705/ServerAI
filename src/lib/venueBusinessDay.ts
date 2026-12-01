const venueCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
})

export function venueBusinessDay(date = new Date()): string {
  return venueCalendar.format(date)
}
