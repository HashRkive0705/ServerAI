import { useState } from 'react'
import { useAuth } from './context/AuthContext'

import LoginScreen from './components/LoginScreen'
import Sidebar from './components/Sidebar'
import Header from './components/Header'

import DashboardScreen from './components/DashboardScreen'
import InventoryScreen from './components/InventoryScreen'
import MenuScreen from './components/MenuScreen'
import ReservationsScreen from './components/ReservationsScreen'
import IntelligenceScreen from './components/IntelligenceScreen'
import OrderDetailsScreen from './components/OrderDetailsScreen'
import WaitlistScreen from './components/WaitlistScreen'
import KitchenDisplayScreen from './components/KitchenDisplayScreen'
import GuestRelationsScreen from './components/GuestRelationsScreen'
import NewOrderScreen from './components/NewOrderScreen'
import AiCopilotPanel from './components/AiCopilotPanel'

import {
  initialOrders,
  initialReservations,
  initialMenuItems,
  initialInventory,
  initialStaff,
  initialInsights,
  initialWaitlist,
  initialGuests
} from './data'

import {
  Order,
  OrderItem,
  MenuItem,
  InventoryItem,
  WaitlistItem,
  Guest,
  Reservation
} from './types'

export default function App() {
  const { user, loading, signOut } = useAuth()

  // Active sidebar screen
  const [activeTab, setActiveTab] = useState('dashboard')

  // Global state
  const [orders, setOrders] = useState<Order[]>(initialOrders)
  const [reservations, setReservations] = useState<Reservation[]>(initialReservations)
  const [inventory, setInventory] = useState<InventoryItem[]>(initialInventory)
  const [menuItems, setMenuItems] = useState<MenuItem[]>(initialMenuItems)
  const [waitlist, setWaitlist] = useState<WaitlistItem[]>(initialWaitlist)
  const [guests, setGuests] = useState<Guest[]>(initialGuests)
  const [staff, setStaff] = useState(initialStaff)
  const [insights] = useState(initialInsights)

  const [isSimulating, setIsSimulating] = useState(false)
  const [isAiPanelOpen, setIsAiPanelOpen] = useState(false)
  const [, setSearchQuery] = useState('')

  // -------------------------
  // ORDER HANDLERS
  // -------------------------

  const handleUpdateOrderStatus = (
    orderId: string,
    status: Order['status']
  ) => {
    setOrders(prev =>
      prev.map(order => {
        if (order.id !== orderId) return order
        const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        const timeline = { ...order.timeline }
        if (status === 'Preparing') timeline.preparing = timeNow
        if (status === 'Ready') timeline.ready = timeNow
        if (status === 'Served') timeline.served = timeNow

        return { ...order, status, timeline }
      })
    )
  }

  const handleCancelOrder = (orderId: string) => {
    setOrders(prev =>
      prev.map(order =>
        order.id === orderId
          ? { ...order, status: 'Served' }
          : order
      )
    )
  }

  const handleAlertServer = (
    orderId: string,
    waiterName: string
  ) => {
    alert(
      `Server ${waiterName} has been alerted for order ${orderId}.`
    )
  }

  const handleAddOrder = (
    customerName: string,
    tableNo: string,
    items: OrderItem[],
    specialInstructions: string
  ) => {
    const total = items.reduce((sum, it) => sum + (it.price * it.quantity), 0)
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const newOrder: Order = {
      id: `ORD-${Math.floor(8844 + Math.random() * 200)}`,
      customerName,
      tableNo,
      waiterName: 'Julian V.',
      items,
      status: 'Pending',
      total,
      time: timeNow,
      paymentStatus: 'Unpaid',
      specialInstructions: specialInstructions || undefined,
      timeline: {
        received: timeNow
      }
    }
    setOrders(prev => [newOrder, ...prev])
  }

  const handleCompleteKitchenItem = (orderId: string, itemName: string) => {
    console.log(`Kitchen completed ${itemName} for ${orderId}`)
  }

  // -------------------------
  // RESERVATION HANDLERS
  // -------------------------

  const handleSeatReservation = (reservationId: string) => {
    setReservations(prev =>
      prev.map(reservation =>
        reservation.id === reservationId
          ? { ...reservation, status: 'Seated' }
          : reservation
      )
    )
  }

  const handleCancelReservation = (reservationId: string) => {
    setReservations(prev =>
      prev.map(reservation =>
        reservation.id === reservationId
          ? { ...reservation, status: 'Cancelled' }
          : reservation
      )
    )
  }

  const handleAddReservation = (res: Omit<Reservation, 'id'>) => {
    const newRes: Reservation = {
      ...res,
      id: `RES-${String(reservations.length + 101).padStart(4, '0')}`
    }
    setReservations(prev => [newRes, ...prev])
  }

  // -------------------------
  // INVENTORY HANDLERS
  // -------------------------

  const handleRestockItem = (id: string, amount: number) => {
    setInventory(prev =>
      prev.map(item => {
        if (item.id === id) {
          const newStock = item.currentStock + amount
          const status: InventoryItem['status'] =
            newStock === 0
              ? 'Out of Stock'
              : newStock < item.minStock
              ? 'Low Stock'
              : 'In Stock'
          return { ...item, currentStock: newStock, status }
        }
        return item
      })
    )
  }

  const handlePlacePurchaseOrder = (
    itemName: string,
    supplier: string,
    qty: number,
    price: number
  ) => {
    console.log(`Purchase order placed: ${qty}x ${itemName} from ${supplier} (Total: ₹${price})`)
  }

  // -------------------------
  // MENU HANDLERS
  // -------------------------

  const handleAddMenuItem = (item: Omit<MenuItem, 'id'>) => {
    const newItem: MenuItem = {
      ...item,
      id: `MNU-${String(menuItems.length + 1).padStart(3, '0')}`
    }
    setMenuItems(prev => [...prev, newItem])
  }

  const handleToggleAvailability = (id: string) => {
    setMenuItems(prev =>
      prev.map(m => (m.id === id ? { ...m, isAvailable: !m.isAvailable } : m))
    )
  }

  const handleUpdatePrice = (id: string, newPrice: number) => {
    setMenuItems(prev =>
      prev.map(m => (m.id === id ? { ...m, price: newPrice } : m))
    )
  }

  const handleUpdateMenuItem = (updatedItem: MenuItem) => {
    setMenuItems(prev =>
      prev.map(m => (m.id === updatedItem.id ? updatedItem : m))
    )
  }

  // -------------------------
  // WAITLIST HANDLERS
  // -------------------------

  const handleAddWaitlist = (item: Omit<WaitlistItem, 'id'>) => {
    const newItem: WaitlistItem = {
      ...item,
      id: `WLT-${String(waitlist.length + 1).padStart(2, '0')}`
    }
    setWaitlist(prev => [newItem, ...prev])
  }

  const handleUpdateWaitlistStatus = (
    id: string,
    status: WaitlistItem['status']
  ) => {
    setWaitlist(prev =>
      prev.map(w => (w.id === id ? { ...w, status } : w))
    )
  }

  const handleSeatParty = (waitlistId: string) => {
    setWaitlist(prev =>
      prev.map(w => (w.id === waitlistId ? { ...w, status: 'Seated' } : w))
    )
  }

  // -------------------------
  // GUEST CRM HANDLERS
  // -------------------------

  const handleAddGuest = (guest: Omit<Guest, 'id'>) => {
    const newGuest: Guest = {
      ...guest,
      id: `GST-${Math.floor(1000 + Math.random() * 9000)}`
    }
    setGuests(prev => [newGuest, ...prev])
  }

  const handleUpdateGuestPreferences = (
    id: string,
    preferences: string[]
  ) => {
    setGuests(prev =>
      prev.map(g => (g.id === id ? { ...g, preferences } : g))
    )
  }

  // -------------------------
  // STAFF & SIMULATION
  // -------------------------

  const handleToggleStaffShift = (staffId: string) => {
    setStaff(prev =>
      prev.map(s =>
        s.id === staffId
          ? {
              ...s,
              status: s.status === 'ON SHIFT' ? 'OFF SHIFT' : 'ON SHIFT'
            }
          : s
      )
    )
  }

  const handleSimulateRush = () => {
    setIsSimulating(true)
    setTimeout(() => {
      setIsSimulating(false)
    }, 4000)
  }

  const handleTriggerAction = (title: string) => {
    alert(`ServeAI Action Executed: ${title}`)
  }

  // -------------------------
  // LOADING
  // -------------------------

  if (loading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        Loading...
      </div>
    )
  }

  // -------------------------
  // LOGIN
  // -------------------------

  if (!user) {
    return <LoginScreen />
  }

  // -------------------------
  // MAIN APP
  // -------------------------

  return (
    <div className="flex h-screen bg-[#070A13] text-white overflow-hidden">

      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onLogout={signOut}
        pendingOrdersCount={
          orders.filter(o => o.status === 'Pending').length
        }
        lowStockCount={
          inventory.filter(
            i =>
              i.status === 'Critical' ||
              i.status === 'Out of Stock'
          ).length
        }
      />

      <div className="flex-1 flex flex-col overflow-hidden">

        <Header
          userName={user?.email ? user.email.split('@')[0] : 'Julian V.'}
          userRole="General Manager"
          onSearch={setSearchQuery}
          onToggleAiPanel={() => setIsAiPanelOpen(prev => !prev)}
          isAiPanelOpen={isAiPanelOpen}
        />

        <main className="flex-1 overflow-y-auto p-6">

          {/* 1. DASHBOARD */}
          {activeTab === 'dashboard' && (
            <DashboardScreen
              orders={orders}
              staff={staff}
              inventory={inventory}
              insights={insights}
              onNavigate={setActiveTab}
              onToggleStaffShift={handleToggleStaffShift}
              onSimulateRush={handleSimulateRush}
              isSimulating={isSimulating}
            />
          )}

          {/* 2. POS & ORDERS */}
          {activeTab === 'orders' && (
            <OrderDetailsScreen
              orders={orders}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onCancelOrder={handleCancelOrder}
              onAlertServer={handleAlertServer}
            />
          )}

          {/* 3. WAITLIST & TABLES */}
          {activeTab === 'tables' && (
            <WaitlistScreen
              waitlist={waitlist}
              onAddWaitlist={handleAddWaitlist}
              onUpdateWaitlistStatus={handleUpdateWaitlistStatus}
              onSeatParty={handleSeatParty}
              orders={orders}
            />
          )}

          {/* 4. KITCHEN DISPLAY */}
          {activeTab === 'kitchen' && (
            <KitchenDisplayScreen
              orders={orders}
              onCompleteItem={handleCompleteKitchenItem}
              onUpdateOrderStatus={handleUpdateOrderStatus}
            />
          )}

          {/* 5. RESERVATIONS */}
          {activeTab === 'reservations' && (
            <ReservationsScreen
              reservations={reservations}
              onSeatReservation={handleSeatReservation}
              onCancelReservation={handleCancelReservation}
              onAddReservation={handleAddReservation}
            />
          )}

          {/* 6. MENU */}
          {activeTab === 'menu' && (
            <MenuScreen
              menuItems={menuItems}
              onAddMenuItem={handleAddMenuItem}
              onToggleAvailability={handleToggleAvailability}
              onUpdatePrice={handleUpdatePrice}
            />
          )}

          {/* 7. INVENTORY */}
          {activeTab === 'inventory' && (
            <InventoryScreen
              inventory={inventory}
              onRestockItem={handleRestockItem}
              onPlacePurchaseOrder={handlePlacePurchaseOrder}
            />
          )}

          {/* 8. GUEST RELATIONS */}
          {activeTab === 'guests' && (
            <GuestRelationsScreen
              guests={guests}
              onAddGuest={handleAddGuest}
              onUpdateGuestPreferences={handleUpdateGuestPreferences}
            />
          )}

          {/* 9. INTELLIGENCE */}
          {activeTab === 'intelligence' && (
            <IntelligenceScreen
              insights={insights}
              onTriggerAction={handleTriggerAction}
            />
          )}

          {/* 10. NEW ORDER (POS) */}
          {(activeTab === 'orders-new' || activeTab === 'new-order') && (
            <NewOrderScreen
              menuItems={menuItems}
              onAddOrder={handleAddOrder}
              onNavigate={setActiveTab}
              onAddMenuItem={handleAddMenuItem}
              onUpdateMenuItem={handleUpdateMenuItem}
            />
          )}

        </main>

      </div>

      {/* AI COPILOT DRAWER */}
      {isAiPanelOpen && (
        <AiCopilotPanel
          onClose={() => setIsAiPanelOpen(false)}
          onNavigate={(tab) => {
            setActiveTab(tab)
            setIsAiPanelOpen(false)
          }}
          onTriggerSimulateRush={handleSimulateRush}
          onTriggerProcure={() => {
            setActiveTab('inventory')
            setIsAiPanelOpen(false)
          }}
        />
      )}

    </div>
  )
}