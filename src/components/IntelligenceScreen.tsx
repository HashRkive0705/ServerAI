import { BrainCircuit, PackageOpen } from 'lucide-react'
import type { InventoryItem, Reservation } from '../types'
import CoversForecast from './CoversForecast'
import IngredientDemand from './IngredientDemand'
import VenueInsights from './VenueInsights'
import VoucherDesk from './VoucherDesk'
import MenuPerformance from './MenuPerformance'

export default function IntelligenceScreen({ inventory, reservations, forecastRestaurantId, onOpenInventory, onPurchaseCreated }: {
  inventory: InventoryItem[]
  reservations: Reservation[]
  forecastRestaurantId?: string
  onOpenInventory: () => void
  onPurchaseCreated: () => void
}) {
  const pending = reservations.filter(reservation => reservation.status === 'Expected')
  const expectedGuests = pending.reduce((sum, reservation) => sum + reservation.partySize, 0)
  const flagged = inventory.filter(item => item.currentStock <= item.minStock)
    .sort((left, right) => (right.minStock - right.currentStock) - (left.minStock - left.currentStock))

  return (
    <section id="intelligence_screen" className="space-y-6 p-4 sm:p-8">
      <h2 className="flex items-center gap-2 text-2xl font-bold"><BrainCircuit size={22} className="text-[#E6B94F]" /> Restaurant intelligence</h2>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-[#285044] bg-[#123127] p-5">
          <h3 className="font-semibold">Reservations</h3>
          <p className="mt-2 text-sm text-gray-300">
            {reservations.length ? `${pending.length} expected bookings for ${expectedGuests} guests in the loaded records.`
              : 'No reservation records are available in this session.'}
          </p>
        </section>
        <section className="rounded-xl border border-[#285044] bg-[#123127] p-5">
          <h3 className="flex items-center gap-2 font-semibold"><PackageOpen size={16} /> Stock to review</h3>
          {flagged.length ? <ul className="mt-2 divide-y divide-[#285044] text-sm">
            {flagged.slice(0, 8).map(item => <li key={item.id} className="grid grid-cols-[1fr_auto] gap-3 py-2">
              <span>{item.name}</span>
              <span className="text-gray-300">{item.currentStock} {item.unit} recorded · {item.minStock} {item.unit} minimum</span>
            </li>)}
          </ul> : <p className="mt-2 text-sm text-gray-300">{inventory.length
            ? 'All loaded stock quantities exceed their recorded minimums.' : 'No inventory records are available in this session.'}</p>}
          {flagged.length > 0 && <>
            <p className="mt-2 text-sm text-gray-300">Check physical quantities and open deliveries before placing another order.</p>
            <button type="button" onClick={onOpenInventory} className="mt-3 rounded border border-[#285044] px-3 py-2 text-sm text-[#E6B94F]">
              Open inventory
            </button>
          </>}
        </section>
      </div>
      {forecastRestaurantId && <CoversForecast key={forecastRestaurantId} restaurantId={forecastRestaurantId} />}
      {forecastRestaurantId && <IngredientDemand key={`ingredient-${forecastRestaurantId}`} restaurantId={forecastRestaurantId} inventory={inventory} onPurchaseCreated={onPurchaseCreated} />}
      {forecastRestaurantId && <VenueInsights key={`insights-${forecastRestaurantId}`} restaurantId={forecastRestaurantId} onOpenInventory={onOpenInventory} />}
      {forecastRestaurantId && <MenuPerformance key={`menu-${forecastRestaurantId}`} restaurantId={forecastRestaurantId} />}
      {forecastRestaurantId && <VoucherDesk key={`vouchers-${forecastRestaurantId}`} restaurantId={forecastRestaurantId} />}
    </section>
  )
}
