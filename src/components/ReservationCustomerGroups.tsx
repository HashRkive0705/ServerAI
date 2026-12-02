import { customerGroupReview } from '../lib/venueRecommendations'

const cohorts = [
  ['recent_single', 'One recorded visit, active in the last 30 days'],
  ['recent_repeat', 'Repeat visits, active in the last 30 days'],
  ['inactive_30_days', 'Last recorded visit more than 30 days ago']
] as const

export type ReservationCohorts = {
  through: string
  segments: Record<typeof cohorts[number][0], number | null>
}

export default function ReservationCustomerGroups({ through, segments }: ReservationCohorts) {
  return (
    <div>
      <h4 className="font-medium">Reservation customer groups</h4>
      <p className="mt-1 text-sm text-gray-300">Identified customers with completed reservations in the 90 days through {through}. Multiple bookings on the same venue-local date count as one visit day. Groups with fewer than five customers are withheld.</p>
      <dl className="mt-2 divide-y divide-[#285044] text-sm">
        {cohorts.map(([key, label]) => {
          const count = segments[key]
          const review = customerGroupReview(key, count)
          return <div key={key} className="py-2">
            <div className="flex justify-between gap-3"><dt>{label}</dt><dd>{review ? count : 'Withheld'}</dd></div>
            {review && <dd className="mt-1 text-gray-300">{review}</dd>}
          </div>
        })}
      </dl>
      <p className="mt-2 text-sm text-gray-300">These counts cover identified reservation customers. Walk-ins and customers with no completed reservation may be missing. Withheld groups cannot support a recommendation.</p>
    </div>
  )
}
