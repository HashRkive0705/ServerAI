import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { completeOrderLine, orderStatusPatch } from './lib/orderWorkflow'
import { watchRestaurantRows } from './lib/watchRestaurantRows'
import { defaultVenueTimeZone, venueBusinessDay } from './lib/venueBusinessDay'
import { isTimesheetDate, staffAttendanceRecord, timesheetCsv } from './lib/timesheet'
import { canOpenWorkspaceTab, staffRoleLabels, staffWorkspaceRole } from './lib/workspaceAccess'
import { useAuth } from './context/AuthContext'

import Sidebar from './components/Sidebar'
import Header from './components/Header'
import VenueAccess, { VenueInvitation } from './components/VenueAccess'

import { topRowTiles, bottomRowTiles } from './servoraTiles'
import { MediaTile } from './components/servora/MediaTile'
import { BrandOverlay } from './components/servora/BrandOverlay'
import { PortalActions } from './components/servora/PortalActions'
import { PortalModal } from './components/servora/PortalModal'

import { PortalType } from './types'

import {
  Order,
  OrderItem,
  MenuItem,
  InventoryItem,
  WaitlistItem,
  Guest,
  Reservation,
  AIInsight,
  Staff,
  StaffAttendance,
  PendingPurchase
} from './types'

const DashboardScreen = lazy(() => import('./components/DashboardScreen'))
const InventoryScreen = lazy(() => import('./components/InventoryScreen'))
const MenuScreen = lazy(() => import('./components/MenuScreen'))
const ReservationsScreen = lazy(() => import('./components/ReservationsScreen'))
const IntelligenceScreen = lazy(() => import('./components/IntelligenceScreen'))
const OrderDetailsScreen = lazy(() => import('./components/OrderDetailsScreen'))
const WaitlistScreen = lazy(() => import('./components/WaitlistScreen'))
const KitchenDisplayScreen = lazy(() => import('./components/KitchenDisplayScreen'))
const GuestRelationsScreen = lazy(() => import('./components/GuestRelationsScreen'))
const NewOrderScreen = lazy(() => import('./components/NewOrderScreen'))
const AiCopilotPanel = lazy(() => import('./components/AiCopilotPanel'))

type RestaurantTable = {
  id: string
  tableNumber: number
  tableReference: string
  capacity: number
  status: 'Occupied' | 'Vacant'
  occupied: boolean
  currentGuest: string
  section: string
}

export default function App() {
  const { user, profile, restaurantId } = useAuth()
  return <RestaurantWorkspace key={JSON.stringify([user?.id, restaurantId, profile?.role])} />
}

type PersistedReservation = Reservation & { version: number }
type PersistedOrder = Order & {
  recordedPaymentStatus: Order['paymentStatus'] | null
  recordedTotal: number | string | null
  kitchenRevision: string | null
}

function RestaurantWorkspace() {
  const { user, profile, loading, signOut, reloadProfile } = useAuth()
  const staffRole = staffWorkspaceRole(profile, user?.id)
  const restaurantId = staffRole ? profile?.restaurant_id ?? null : null
  const floorAccess = staffRole !== 'kitchen'
  const manageAttendance = staffRole === 'admin' || staffRole === 'manager'
  const [attendanceTimeZone, setAttendanceTimeZone] = useState<string | null>(null)
  const kitchenOnly = staffRole === 'kitchen'
  const refreshOrders = useRef<(() => Promise<void>) | null>(null)
  const refreshWaitlist = useRef<(() => Promise<void>) | null>(null)
  const refreshTables = useRef<(() => Promise<void>) | null>(null)
  const [kitchenFeedError, setKitchenFeedError] = useState<string | null>(null)
  const refreshReservations = useRef<(() => Promise<void>) | null>(null)

  const [activePortal, setActivePortal] =
    useState<PortalType>(null)

  // -------------------------
  // GLOBAL STATE
  // -------------------------

  const [requestedTab, setRequestedTab] = useState('dashboard')
  const [orderPrefill, setOrderPrefill] = useState<{ customerName: string; tableNo: string; reservationId?: string; walkinVisitId?: string; tableId?: string } | null>(null)
  const activeTab = canOpenWorkspaceTab(staffRole, requestedTab) ? requestedTab
    : staffRole === 'kitchen' ? 'kitchen' : 'dashboard'
  const setActiveTab = (tab: string) => {
    if (canOpenWorkspaceTab(staffRole, tab)) {
      setOrderPrefill(null)
      setRequestedTab(tab)
    }
  }

  const [orders, setOrders] =
    useState<PersistedOrder[]>([])

  const [reservations, setReservations] =
    useState<PersistedReservation[]>([])

  const [inventory, setInventory] =
    useState<InventoryItem[]>([])

  const [tables, setTables] =
    useState<RestaurantTable[]>([])

  const [purchaseQueue, setPurchaseQueue] = useState<{ restaurantId: string; rows: PendingPurchase[] } | null>(null)
  const [purchaseQueueRevision, setPurchaseQueueRevision] = useState(0)

  const [menuItems, setMenuItems] =
    useState<MenuItem[]>([])

  const [waitlist, setWaitlist] =
    useState<WaitlistItem[]>([])

  const [guests, setGuests] =
    useState<Guest[]>([])
  const [guestLoad, setGuestLoad] = useState<'loading' | 'loaded' | 'failed'>('loading')

  const [staff, setStaff] =
  useState<Staff[]>([])

 const [attendance, setAttendance] =
  useState<StaffAttendance[]>([])

  const [insights, setInsights] =
    useState<AIInsight[]>([])

  useEffect(() => {
    setWaitlist([])
    if (!restaurantId || !floorAccess) return
    async function loadWaitlist(signal: AbortSignal) {
      const { data, error } = await supabase.from('waitlist_entries')
        .select('id,name,size,time_added,est_wait_time,status,notes,phone')
        .eq('restaurant_id', restaurantId).order('created_at', { ascending: false })
        .abortSignal(signal)
      if (signal.aborted) return
      if (error) {
        console.error('Unable to load waitlist:', error.code)
        return
      }
      setWaitlist(data.map(row => ({
        id: row.id, name: row.name, size: row.size, timeAdded: row.time_added,
        estWaitTime: row.est_wait_time, status: row.status, notes: row.notes, phone: row.phone
      })))
    }
    const stop = watchRestaurantRows(supabase, 'waitlist_entries', restaurantId, loadWaitlist)
    refreshWaitlist.current = stop.refresh
    return () => {
      stop()
      refreshWaitlist.current = null
    }
  }, [restaurantId, floorAccess])

  // -------------------------
  // LOAD AI INSIGHTS
  // -------------------------

  useEffect(() => {
    if (!restaurantId || !floorAccess) return

    const loadInsights = async () => {
      const { data, error } = await supabase
        .from('ai_insights')
        .select(`
          id,
          restaurant_id,
          title,
          description,
          impact,
          category,
          created_at
        `)
        .eq('restaurant_id', restaurantId)
        .order('created_at', {
          ascending: false
        })

      if (error) {
        console.error(
          'Failed to load AI insights:',
          error
        )
        return
      }

      const loadedInsights: AIInsight[] =
  (data ?? []).map(insight => ({
    id: insight.id,
    title: insight.title ?? '',
    description: insight.description ?? '',
    category: insight.category,
    impact: insight.impact,
    severity: insight.impact,
    createdAt: insight.created_at ?? ''
  }))

      setInsights(loadedInsights)
    }

    loadInsights()
  }, [restaurantId])
// -------------------------
// LOAD STAFF
// -------------------------

useEffect(() => {
  if (!restaurantId || !floorAccess) return

  const loadStaff = async () => {
    const { data, error } = await supabase
      .from('staff')
      .select(`
        id,
        restaurant_id,
        user_id,
        name,
        role,
        status,
        section,
        avatar
      `)
      .eq('restaurant_id', restaurantId)
      .order('created_at', {
        ascending: true
      })

    if (error) {
      console.error('Failed to load staff:', error)
      return
    }

    const loadedStaff: Staff[] =
      (data ?? []).map(member => ({
        id: member.id,
        name: member.name ?? 'Staff Member',
        role: member.role ?? 'Staff',
        status: 'OFF SHIFT',
        section: member.section ?? '',
        avatar: member.avatar ?? ''
      }))

    setStaff(loadedStaff)
  }

  loadStaff()
}, [restaurantId])
  // -------------------------
  // LOAD STAFF ATTENDANCE
  // -------------------------

  useEffect(() => {
    if (!restaurantId || !manageAttendance) return
    const controller = new AbortController()
    void supabase.from('restaurants').select('attendance_timezone').eq('id', restaurantId)
      .abortSignal(controller.signal).single().then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error) {
          console.error('Could not load the venue attendance timezone', error)
          return
        }
        try {
          venueBusinessDay(new Date(), data.attendance_timezone)
          setAttendanceTimeZone(data.attendance_timezone)
        } catch {
          console.error('The venue attendance timezone is unsupported in this browser.')
        }
      })
    return () => controller.abort()
  }, [restaurantId, manageAttendance])

  useEffect(() => {
    if (!restaurantId || !manageAttendance || !attendanceTimeZone) return

    const loadAttendance = async () => {
      const today =
        venueBusinessDay(new Date(), attendanceTimeZone)

      const { data, error } = await supabase
        .from('staff_attendance')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .or(`date.eq.${today},and(status.eq.Present,check_in.not.is.null,check_out.is.null)`)
        .order('check_in', { ascending: false, nullsFirst: false })

      if (error) {
        console.error(
          'Failed to load staff attendance:',
          error
        )
        return
      }

   const loadedAttendance: StaffAttendance[] =
        (data ?? []).map(record => ({
          id: record.id,
          restaurantId: record.restaurant_id,
          staffId: record.staff_id,
          date: record.date,
          checkIn: record.check_in,
          checkOut: record.check_out,
          status: record.status,
          markedBy: record.marked_by,
          notes: record.notes
        }))

      setAttendance(loadedAttendance)

      setStaff(prev =>
        prev.map(member => {
          const record = staffAttendanceRecord(loadedAttendance, member.id, today)

          if (!record) return member

          const isOnShift =
            record.status === 'Present' &&
            !!record.checkIn &&
            !record.checkOut

          return {
            ...member,
            status: isOnShift ? 'ON SHIFT' : 'OFF SHIFT'
          }
        })
      )
    }

    loadAttendance()
  }, [restaurantId, manageAttendance, attendanceTimeZone])

  const [isAiPanelOpen, setIsAiPanelOpen] =
    useState(false)

  const [, setSearchQuery] =
    useState('')
useEffect(() => {
  setStaff(prev =>
    prev.map(member => {
      const record = attendance.find(
        attendanceRecord =>
          attendanceRecord.staffId === member.id
      )

      if (!record) {
        return {
          ...member,
          status: 'OFF SHIFT'
        }
      }

      const isOnShift =
        record.status === 'Present' &&
        !!record.checkIn &&
        !record.checkOut

      return {
        ...member,
        status: isOnShift
          ? 'ON SHIFT'
          : 'OFF SHIFT'
      }
    })
  )
}, [attendance])
  // -------------------------
// LOAD ORDERS
// -------------------------

useEffect(() => {
  setOrders([])
  if (!restaurantId) return
  const loadOrders = async (signal: AbortSignal) => {
    const { data, error } = kitchenOnly
      ? await supabase.rpc('serverai_kitchen_tickets', { p_restaurant_id: restaurantId }).abortSignal(signal)
      : await supabase
      .from('orders')
      .select(`
        id,
        restaurant_id,
        customer_name,
        table_no,
        waiter_name,
        items,
        total,
        time,
        created_at,
        status, payment_status, payment_method, special_instructions, timeline
      `)
      .eq('restaurant_id', restaurantId)
      .order('created_at', {
        ascending: false
      })
      .abortSignal(signal)

    if (signal.aborted) return
    if (error) {
      if (kitchenOnly) {
        setOrders([])
        setKitchenFeedError(error.code === 'PGRST202' || error.code === '42883'
          ? 'The kitchen feed is unavailable until the staging database and app are updated together.'
          : 'Could not load kitchen tickets. Check your connection or venue access and retry.')
      }
      console.error(
        'Failed to load orders:',
        error
      )
      return
    }

    const loadedOrders: PersistedOrder[] =
      (data ?? []).map(order => {
        const items = Array.isArray(order.items)
          ? order.items
          : []

        const calculatedTotal = items.reduce(
          (sum: number, item: any) =>
            sum +
            Number(item.price ?? 0) *
              Number(
                item.qty ??
                  item.quantity ??
                  1
              ),
          0
        )

        return {
          id: order.id,
          customerName:
            order.customer_name ?? 'Guest',
          tableNo:
            order.table_no ?? 'N/A',
          waiterName:
            order.waiter_name ?? 'Unassigned',
          items,
          status:
            order.status as Order['status'],
          total:
            Number(
              order.total ?? calculatedTotal
            ),
          recordedTotal: order.total ?? null,
          kitchenRevision: order.revision ?? null,
          time: order.time ?? '',
          createdAt: order.created_at,
          paymentStatus: order.payment_status ?? 'Unpaid',
          recordedPaymentStatus: order.payment_status ?? null,
          paymentMethod: order.payment_method ?? undefined,
          specialInstructions: order.special_instructions ?? undefined,
          timeline: {
            received: order.time ?? '',
            ...order.timeline
          }
        }
      })

    if (kitchenOnly) {
      setKitchenFeedError(loadedOrders.some(order => !order.kitchenRevision)
        ? 'Kitchen actions require the kitchen revision migration. You can still view tickets.'
        : null)
    }
    setOrders(loadedOrders)
  }

  const stop = watchRestaurantRows(supabase, 'orders', restaurantId, loadOrders,
    kitchenOnly ? { realtime: false, intervalMs: 5_000 } : undefined)
  refreshOrders.current = stop.refresh
  return () => {
    stop()
    refreshOrders.current = null
  }
}, [restaurantId, kitchenOnly])

  // -------------------------
  // LOAD RESERVATIONS
  // -------------------------

  useEffect(() => {
    setReservations([])
    if (!restaurantId || !floorAccess) return
    const loadReservations = async (signal: AbortSignal) => {
      const { data, error } = await supabase
        .from('reservations')
        .select(`
          id,
          restaurant_id,
          guest_name,
          time,
          party_size,
          table_no,
          status,
          version,
          phone,
          notes
        `)
        .eq('restaurant_id', restaurantId)
        .order('created_at', {
          ascending: false
        })
        .abortSignal(signal)

      if (signal.aborted) return
      if (error) {
        console.error(
          'Failed to load reservations:',
          error
        )
        return
      }

      const loadedReservations: PersistedReservation[] =
        (data ?? []).map(
          reservation => ({
            id: reservation.id,
            version: reservation.version,
            guestName:
              reservation.guest_name ??
              'Guest',
            phone:
              reservation.phone ?? '',
            partySize:
              Number(
                reservation.party_size ??
                  1
              ),
            tableNo:
              reservation.table_no ??
              'Unassigned',
            time:
              reservation.time ?? '',
            status:
              reservation.status as Reservation['status'],
            notes:
              reservation.notes ?? ''
          })
        )

      setReservations(
        loadedReservations
      )
    }

    const stop = watchRestaurantRows(supabase, 'reservations', restaurantId, loadReservations)
    refreshReservations.current = stop.refresh
    return () => {
      stop()
      refreshReservations.current = null
    }
  }, [restaurantId, floorAccess])

  // -------------------------
  // LOAD GUESTS
  // -------------------------

  useEffect(() => {
    if (!restaurantId || !floorAccess) return

    const loadGuests = async () => {
      const { data, error } = await supabase
        .from('guests')
        .select(`
          id,
          restaurant_id,
          name,
          phone,
          email,
          visits,
          avg_spend,
          tier,
          preferences,
          last_visit
        `)
        .eq('restaurant_id', restaurantId)
        .order('created_at', {
          ascending: false
        })

      if (error) {
        console.error(
          'Failed to load guests:',
          error
        )
        setGuestLoad('failed')
        return
      }

      const loadedGuests: Guest[] =
        (data ?? []).map(guest => ({
          id: guest.id,
          name: guest.name ?? '',
          phone: guest.phone ?? '',
          email: guest.email ?? '',
          visits: Number(
            guest.visits ?? 0
          ),
          avgSpend: Number(
            guest.avg_spend ?? 0
          ),
          tier:
            guest.tier as Guest['tier'],
          preferences:
            Array.isArray(
              guest.preferences
            )
              ? guest.preferences
              : [],
          lastVisit:
            guest.last_visit ?? ''
        }))

      setGuests(loadedGuests)
      setGuestLoad('loaded')
    }

    loadGuests()
  }, [restaurantId])

  // -------------------------
  // MENU LOADING
  // -------------------------

  useEffect(() => {
    if (!restaurantId || !floorAccess) return

    async function loadMenuItems() {
      const { data, error } = await supabase
        .from('menu_items')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .order('created_at', {
          ascending: false
        })

      if (error) {
        console.error(
          'Failed to load menu items:',
          error
        )
        return
      }

      const formattedItems: MenuItem[] =
        (data ?? []).map(item => ({
          id: item.id,
          name: item.name,
          price: Number(item.price),
          description:
            item.description ?? '',
          category: item.category,
          isAvailable:
            item.is_available,
          image:
            item.image ?? '',
          rating: item.rating
            ? Number(item.rating)
            : undefined,
          prepTime:
            item.prep_time ?? 0
        }))

      setMenuItems(
        formattedItems
      )
    }

    loadMenuItems()
  }, [restaurantId])

  // -------------------------
  // INVENTORY LOADING
  // -------------------------

  const refreshInventory = useRef<(() => Promise<void>) | null>(null)
  useEffect(() => {
    if (!restaurantId || !floorAccess) return

    async function loadInventory(signal: AbortSignal) {
      const { data, error } =
        await supabase
          .from('inventory_items')
          .select('*')
          .eq(
            'restaurant_id',
            restaurantId
          )
          .order('created_at', {
            ascending: false
          })
          .abortSignal(signal)

      if (signal.aborted) return
      if (error) {
        console.error(
          'Failed to load inventory:',
          error
        )
        return
      }

      const formattedInventory:
        InventoryItem[] =
        (data ?? []).map(item => ({
          id: item.id,
          name: item.name,
          category: item.category,
          currentStock:
            Number(
              item.current_stock
            ),
          minStock:
            Number(
              item.min_stock
            ),
          unit: item.unit,
          pricePerUnit:
            Number(
              item.price_per_unit
            ),
          status: item.status
        }))

      setInventory(
        formattedInventory
      )
    }

    const stop = watchRestaurantRows(supabase, 'inventory_items', restaurantId, loadInventory)
    refreshInventory.current = stop.refresh
    return () => {
      refreshInventory.current = null
      stop()
    }
  }, [restaurantId])

  // -------------------------
  // TABLES LOADING
  // -------------------------

  useEffect(() => {
    setTables([])
    if (!restaurantId || !floorAccess) return

    async function loadTables(signal: AbortSignal) {
      const { data, error } =
        await supabase
          .from('tables')
          .select(`
            id,
            restaurant_id,
            table_number,
            capacity,
            status,
            current_guest,
            section
          `)
          .eq(
            'restaurant_id',
            restaurantId
          )
          .abortSignal(signal)

      if (signal.aborted) return
      if (error) {
        console.error(
          'Failed to load tables:',
          error
        )
        return
      }

      const formattedTables:
        RestaurantTable[] =
        (data ?? [])
          .map(table => ({
            id: table.id,
            tableReference: table.table_number ?? '',
            tableNumber:
              Number(
                table.table_number
              ),
            capacity:
              Number(
                table.capacity
              ),
            status:
  ['available', 'Vacant'].includes(table.status)
    ? ('Vacant' as const)
    : ('Occupied' as const),
            occupied: String(table.status).toLowerCase() === 'occupied',
            currentGuest:
              table.current_guest ??
              '',
            section:
              table.section ?? ''
          }))
          .sort(
            (a, b) =>
              a.tableNumber -
              b.tableNumber
          )

      setTables(formattedTables)
    }

    const stop = watchRestaurantRows(supabase, 'tables', restaurantId, loadTables)
    refreshTables.current = stop.refresh
    return () => {
      stop()
      refreshTables.current = null
    }
  }, [restaurantId, floorAccess])

  // -------------------------
  // PURCHASE ORDER COUNT
  // -------------------------

  useEffect(() => {
    if (!restaurantId || !manageAttendance) return

    let active = true
    void supabase.rpc('serverai_pending_purchases', { p_restaurant_id: restaurantId })
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          console.error('Failed to load purchase queue:', error)
          return
        }
        setPurchaseQueue({ restaurantId, rows: data ?? [] })
      })
    return () => { active = false }
  }, [restaurantId, manageAttendance, purchaseQueueRevision])

  // -------------------------
  // INVENTORY KPI
  // -------------------------

  const inventoryAssetValue =
    inventory.reduce(
      (total, item) =>
        total +
        Number(
          item.currentStock
        ) *
          Number(
            item.pricePerUnit
          ),
      0
    )

  // -------------------------
  // ORDER HANDLERS
  // -------------------------

  const advanceKitchenTicket = async (order: PersistedOrder, lineIndex: number | null) => {
    if (!order.kitchenRevision) {
      alert('Kitchen updates require the kitchen revision migration. Ask your administrator.')
      return
    }
    const { data, error } = await supabase.rpc('serverai_kitchen_advance', {
      p_restaurant_id: restaurantId, p_order_id: order.id, p_line_index: lineIndex,
      p_expected_revision: order.kitchenRevision
    })
    void refreshOrders.current?.()
    if (error || !data) alert('The kitchen ticket changed or could not be saved. Review the refreshed ticket before retrying.')
  }

  const handleUpdateOrderStatus = async (orderId: string, status: Order['status']) => {
    const order = orders.find(({ id }) => id === orderId)
    if (!restaurantId || !order || order.status === status) return
    if (kitchenOnly) {
      if (status === 'Ready') await advanceKitchenTicket(order, null)
      return
    }

    const patch = orderStatusPatch(order, status, new Date().toISOString())
    if (!patch) return

    let update = supabase.from('orders')
      .update(patch)
      .eq('restaurant_id', restaurantId).eq('id', orderId).eq('status', order.status)
    if (status === 'Cancelled') {
      update = order.recordedPaymentStatus === null
        ? update.is('payment_status', null)
        : update.eq('payment_status', order.recordedPaymentStatus)
    }
    if (status === 'Ready' || status === 'Served') {
      update = update.eq('items', JSON.stringify(order.items))
      update = order.recordedTotal === null
        ? update.is('total', null)
        : update.eq('total', order.recordedTotal)
    }
    const { data, error } = await update.select('status, timeline').maybeSingle()

    if (error || !data) {
      void refreshOrders.current?.()
      alert(error?.code === '23514' ? 'Recipe stock is insufficient. Check inventory before marking this order served.'
        : error?.code === '22023' ? 'Check the order and its recipe quantities and units before retrying.'
        : 'The order changed or could not be saved. Refresh and try again.')
      return
    }

    setOrders(current => current.map(saved => saved.id === orderId
      ? { ...saved, status: data.status, timeline: data.timeline }
      : saved))
    if (status === 'Served' || status === 'Completed' || status === 'Cancelled') {
      void refreshInventory.current?.()
    }
  }

  const handleCancelOrder = (orderId: string) => handleUpdateOrderStatus(orderId, 'Cancelled')

  const handleAlertServer = (
    orderId: string,
    waiterName: string
  ) => {
    alert(
      `Server ${waiterName} has been alerted for order ${orderId}.`
    )
  }

  const confirmPendingOrder = useCallback(async (id: string, signal: AbortSignal) => {
    if (!restaurantId) return false
    const { data, error } = await supabase.from('orders').select('id')
      .eq('restaurant_id', restaurantId).eq('id', id).abortSignal(signal).maybeSingle()
    if (error) throw error
    return Boolean(data)
  }, [restaurantId])

  const handleAddOrder = async (
    orderId: string,
    customerName: string,
    tableNo: string,
    items: OrderItem[],
    specialInstructions: string,
    visit?: { reservationId?: string; walkinVisitId?: string; tableId: string }
  ) => {
    if (!restaurantId) throw new Error('Restaurant membership required.')
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0)
    const total = Number(subtotal.toFixed(2))
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const { data, error } = await supabase.from('orders').upsert({
      id: orderId,
      restaurant_id: restaurantId,
      customer_name: customerName,
      table_no: tableNo,
      waiter_name: profile?.full_name?.trim() || null,
      items,
      total,
      time: timeNow,
      timeline: { received: timeNow },
      special_instructions: specialInstructions || null,
      ...(visit?.reservationId ? { reservation_id: visit.reservationId, visit_table_id: visit.tableId }
        : visit?.walkinVisitId ? { walkin_visit_id: visit.walkinVisitId, visit_table_id: visit.tableId } : {}),
      status: 'Pending'
    }, { onConflict: 'id', ignoreDuplicates: true }).select().maybeSingle()
    if (error) throw error

    // If the first response was lost, a retry finds the existing ticket.
    const existing = data ? null : await supabase.from('orders').select('*')
      .eq('restaurant_id', restaurantId).eq('id', orderId).single()
    if (existing?.error) throw existing.error
    const saved = data ?? existing?.data
    if (!saved) throw new Error('Order persistence could not be confirmed.')

    const newOrder: PersistedOrder = {
      id: orderId,
      customerName: saved.customer_name,
      tableNo: saved.table_no,
      waiterName: saved.waiter_name,
      items: saved.items,
      status: saved.status,
      total: Number(saved.total),
      recordedTotal: saved.total ?? null,
      kitchenRevision: null,
      time: saved.time,
      createdAt: saved.created_at,
      paymentStatus: saved.payment_status ?? 'Unpaid',
      recordedPaymentStatus: saved.payment_status ?? null,
      paymentMethod: saved.payment_method ?? undefined,
      specialInstructions: saved.special_instructions ?? undefined,
      timeline: saved.timeline
    }
    setOrders(prev => prev.some(order => order.id === orderId) ? prev : [newOrder, ...prev])
    const sameItems = Array.isArray(saved.items) && saved.items.length === items.length && items.every((item, index) => {
      const line = saved.items[index]
      return line?.menuItemId === item.menuItemId && line?.name === item.name &&
        line?.price === item.price && line?.quantity === item.quantity
    })
    return !data && (!sameItems || saved.customer_name !== customerName ||
      saved.table_no !== tableNo || (saved.special_instructions ?? '') !== specialInstructions ||
      (saved.reservation_id ?? null) !== (visit?.reservationId ?? null) ||
      (saved.walkin_visit_id ?? null) !== (visit?.walkinVisitId ?? null) ||
      (saved.visit_table_id ?? null) !== (visit?.tableId ?? null))
      ? 'previous-ticket' as const : 'saved' as const
  }

  // -------------------------
  // KITCHEN HANDLER
  // -------------------------

  const handleCompleteKitchenItem = async (orderId: string, lineIndex: number) => {
    const order = orders.find(({ id }) => id === orderId)
    if (!order || !restaurantId) return
    if (kitchenOnly) {
      await advanceKitchenTicket(order, lineIndex)
      return
    }

    const items = completeOrderLine(order, lineIndex, new Date().toISOString())
    if (!items) return

    const update = supabase.from('orders')
      .update({ items })
      .eq('restaurant_id', restaurantId).eq('id', orderId)
      .eq('status', order.status).eq('items', JSON.stringify(order.items))
    const { data, error } = await (order.recordedTotal === null
      ? update.is('total', null)
      : update.eq('total', order.recordedTotal)).select('items').maybeSingle()

    if (error || !data) {
      void refreshOrders.current?.()
      alert('The kitchen ticket changed or could not be saved. Refresh and try again.')
      return
    }
    setOrders(current => current.map(saved => saved.id === orderId
      ? { ...saved, items: data.items }
      : saved))
  }

  // -------------------------
  // RESERVATION HANDLERS
  // -------------------------

  const updateReservationStatus = async (
    id: string,
    status: 'Seated' | 'Cancelled' | 'Completed'
  ) => {
    const current = reservations.find(reservation => reservation.id === id)
    if (!restaurantId || !current || current.status !== (status === 'Completed' ? 'Seated' : 'Expected')) return

    const { data, error } = await supabase.from('reservations')
      .update({ status })
      .eq('restaurant_id', restaurantId).eq('id', id).eq('status', current.status)
      .eq('version', current.version)
      .select('status, version').maybeSingle()

    if (error || !data) {
      void refreshReservations.current?.()
      alert('The reservation changed or could not be saved. Check the latest details before retrying.')
      return
    }
    setReservations(rows => rows.map(row => row.id === id && row.version <= data.version
      ? { ...row, status: data.status, version: data.version } : row))
  }

  const handleAddReservation =
    async (
      reservation: Omit<
        Reservation,
        'id'
      >
    ) => {
      if (!restaurantId) {
        console.error(
          'Restaurant ID is missing'
        )

        alert(
          'Restaurant not found.'
        )

        return
      }

      const reservationId = `RES-${crypto.randomUUID()}`

      const { data, error } =
        await supabase
          .from('reservations')
          .insert({
            id: reservationId,
            restaurant_id:
              restaurantId,
            guest_name:
              reservation.guestName,
            time:
              reservation.time,
            party_size:
              reservation.partySize,
            table_no:
              reservation.tableNo,
            status:
              reservation.status,
            phone:
              reservation.phone,
            notes:
              reservation.notes
          })
          .select()
          .single()

      if (error) {
        console.error(
          'SUPABASE RESERVATION ERROR:',
          error
        )

        alert('The reservation could not be saved. Please try again.')

        return
      }

      const newReservation:
        PersistedReservation = {
        ...reservation,
        id: data.id,
        version: data.version
      }

      setReservations(prev => [
        newReservation,
        ...prev
      ])

      alert(
        'Reservation created successfully.'
      )
    }

  // -------------------------
  // MENU HANDLERS
  // -------------------------

  const handleAddMenuItem =
    async (
      item: Omit<
        MenuItem,
        'id'
      >
    ) => {
      if (!restaurantId) {
        alert(
          'Restaurant not found.'
        )

        return
      }

      const { data, error } =
        await supabase
          .from('menu_items')
          .insert({
            restaurant_id:
              restaurantId,
            name: item.name,
            price: item.price,
            description:
              item.description,
            category:
              item.category,
            is_available:
              item.isAvailable,
            image: item.image,
            rating:
              item.rating ??
              null,
            prep_time:
              item.prepTime
          })
          .select()
          .single()

      if (error) {
        console.error(
          'Failed to add menu item:',
          error
        )

        alert(
          'Failed to add menu item. Please try again.'
        )

        return
      }

      const newItem:
        MenuItem = {
        id: data.id,
        name: data.name,
        price:
          Number(
            data.price
          ),
        description:
          data.description ??
          '',
        category:
          data.category,
        isAvailable:
          data.is_available,
        image:
          data.image ?? '',
        rating: data.rating
          ? Number(
              data.rating
            )
          : undefined,
        prepTime:
          data.prep_time ??
          0
      }

      setMenuItems(prev => [
        newItem,
        ...prev
      ])
    }

  // -------------------------
  // INVENTORY HANDLERS
  // -------------------------

  const pendingInventoryReceipts = useRef(new Map<string, string>())

  const handleRestockItem = async (id: string, amount: number) => {
    if (!restaurantId || !Number.isFinite(amount) || amount <= 0) {
      throw new Error('Select an inventory item and enter a positive quantity.')
    }

    const key = JSON.stringify([restaurantId, id, amount])
    const requestId = pendingInventoryReceipts.current.get(key) ?? crypto.randomUUID()
    pendingInventoryReceipts.current.set(key, requestId)
    const { data, error } = await supabase.rpc('serverai_receive_inventory', {
      p_restaurant_id: restaurantId,
      p_item_id: id,
      p_quantity: amount,
      p_request_id: requestId
    }).single<{ id: string; current_stock: number; min_stock: number; status: InventoryItem['status'] }>()

    if (error || !data) {
      console.error('Failed to restock inventory item:', error)
      throw new Error('The receipt could not be confirmed. Retry with the same quantity.')
    }

    pendingInventoryReceipts.current.delete(key)
    setInventory(items => items.map(item => item.id === data.id ? {
      ...item,
      currentStock: Number(data.current_stock),
      minStock: Number(data.min_stock),
      status: data.status
    } : item))
  }

  const handleReceivePurchase = async (purchaseId: string, quantity: number, requestId: string, lot?: { code: string; expires: string | null }) => {
    if (!restaurantId) throw new Error('Restaurant membership required.')
    if (lot) {
      const { error } = await supabase.rpc('serverai_receive_delivery_lot', {
        p_restaurant: restaurantId, p_purchase: purchaseId, p_quantity: quantity,
        p_request: requestId, p_code: lot.code, p_expires: lot.expires
      })
      if (error) throw new Error('Lot receipt could not be confirmed. Check the lot, expiry and remaining quantity before retrying.')
      setPurchaseQueueRevision(revision => revision + 1)
      void refreshInventory.current?.()
      return
    }
    const { data, error } = await supabase.rpc('serverai_receive_purchase_delivery', {
      p_restaurant_id: restaurantId, p_purchase_id: purchaseId, p_quantity: quantity, p_request_id: requestId
    }).single<{ id: string; current_stock: number; min_stock: number; status: InventoryItem['status']; remaining_quantity: number }>()
    if (error?.code === '22023') {
      const refreshed = await supabase.rpc('serverai_pending_purchases', { p_restaurant_id: restaurantId })
      if (!refreshed.error) setPurchaseQueue({ restaurantId, rows: refreshed.data ?? [] })
      throw new Error('Check the remaining quantity before recording this delivery.')
    }
    if (error || !data) throw new Error('The receipt could not be confirmed.')
    setInventory(items => items.map(item => item.id === data.id ? {
      ...item, currentStock: Number(data.current_stock), minStock: Number(data.min_stock), status: data.status
    } : item))
    setPurchaseQueue(previous => previous?.restaurantId === restaurantId
      ? { restaurantId, rows: previous.rows.flatMap(order => order.id !== purchaseId ? [order]
          : Number(data.remaining_quantity) > 0 ? [{ ...order, quantity: Number(data.remaining_quantity) }] : []) }
      : previous)
  }

  const handleReconcileStock = async (itemId: string, expected: number, counted: number, note: string, requestId: string) => {
    if (!restaurantId) throw new Error('Restaurant membership required.')
    const { data, error } = await supabase.rpc('serverai_reconcile_stock', {
      p_restaurant_id: restaurantId, p_item_id: itemId, p_expected_stock: expected,
      p_counted_stock: counted, p_note: note, p_request_id: requestId
    }).single<{ id: string; current_stock: number; min_stock: number; status: InventoryItem['status'] }>()
    if (error?.code === '40001') {
      void refreshInventory.current?.()
      throw new Error('Stock changed. Verify the refreshed quantity and re-enter the physical count.')
    }
    if (error || !data) throw new Error('The count could not be confirmed. Retry the same count and note.')
    setInventory(items => items.map(item => item.id === data.id ? {
      ...item, currentStock: Number(data.current_stock), minStock: Number(data.min_stock), status: data.status
    } : item))
  }

  const handlePlacePurchaseOrder =
    async (
      itemId: string,
      supplier: string,
      qty: number,
      price: number,
      expectedDelivery: string | null
    ) => {
      if (!restaurantId) {
        alert(
          'Restaurant not found.'
        )

        throw new Error(
          'Restaurant not found.'
        )
      }

      if (
        !qty ||
        qty <= 0
      ) {
        alert(
          'Please enter a valid purchase quantity.'
        )

        throw new Error(
          'Invalid purchase quantity.'
        )
      }

      try {
        const item =
          inventory.find(
            i =>
              i.id === itemId
          )

        if (!item) {
          throw new Error(
            `Inventory item "${itemId}" not found.`
          )
        }

        const {
          data,
          error
        } = await supabase
          .from(
            'purchase_orders'
          )
          .insert({
            restaurant_id:
              restaurantId,
            inventory_item_id:
              item.id,
            supplier,
            quantity:
              qty,
            total_price:
              price,
            expected_delivery_on: expectedDelivery,
            status:
              'Placed'
          })
          .select()
          .single()

        if (error) {
          console.error(
            'Failed to create purchase order:',
            error
          )

          throw error
        }

        setPurchaseQueue(previous => ({
          restaurantId,
          rows: [...(previous?.restaurantId === restaurantId ? previous.rows : []), {
            id: String(data.id), inventory_item_id: item.id, supplier, quantity: qty
          }]
        }))
        alert(
          `Purchase order placed: ${qty}x ${item.name} from ${supplier}. ` +
          `(Total: ₹${price.toLocaleString(
            'en-IN'
          )})`
        )
      } catch (error) {
        console.error(
          'Purchase order failed:',
          error
        )

        alert(
          'Failed to place purchase order. Please try again.'
        )

        throw error
      }
    }

  // -------------------------
  // MENU UPDATE HANDLERS
  // -------------------------

  const handleToggleAvailability =
    async (
      id: string
    ) => {
      if (!restaurantId)
        return

      const item =
        menuItems.find(
          m => m.id === id
        )

      if (!item)
        return

      const newAvailability =
        !item.isAvailable

      const { error } =
        await supabase
          .from(
            'menu_items'
          )
          .update({
            is_available:
              newAvailability
          })
          .eq(
            'id',
            id
          )
          .eq(
            'restaurant_id',
            restaurantId
          )

      if (error) {
        console.error(
          'Failed to update menu availability:',
          error
        )

        alert(
          'Failed to update availability. Please try again.'
        )

        return
      }

      setMenuItems(prev =>
        prev.map(m =>
          m.id === id
            ? {
                ...m,
                isAvailable:
                  newAvailability
              }
            : m
        )
      )
    }

  const handleUpdatePrice =
    async (
      id: string,
      newPrice: number
    ) => {
      if (!restaurantId)
        return

      const { error } =
        await supabase
          .from(
            'menu_items'
          )
          .update({
            price:
              newPrice
          })
          .eq(
            'id',
            id
          )
          .eq(
            'restaurant_id',
            restaurantId
          )

      if (error) {
        console.error(
          'Failed to update menu price:',
          error
        )

        alert(
          'Failed to update price. Please try again.'
        )

        return
      }

      setMenuItems(prev =>
        prev.map(m =>
          m.id === id
            ? {
                ...m,
                price:
                  newPrice
              }
            : m
        )
      )
    }

  const handleUpdateMenuItem = async (item: MenuItem) => {
    if (!restaurantId) return
    const { data, error } = await supabase.from('menu_items')
      .update({
        name: item.name, price: item.price, description: item.description,
        category: item.category, is_available: item.isAvailable, image: item.image,
        prep_time: item.prepTime
      })
      .eq('restaurant_id', restaurantId).eq('id', item.id).select('id').maybeSingle()
    if (error || !data) {
      alert('The menu item could not be saved. Please try again.')
      return
    }
    setMenuItems(current => current.map(saved => saved.id === item.id ? item : saved))
  }

  // -------------------------
  // WAITLIST HANDLERS
  // -------------------------

  const handleAddWaitlist = async (item: Omit<WaitlistItem, 'id'>) => {
    if (!restaurantId) return
    const id = `WLT-${crypto.randomUUID()}`
    const { error } = await supabase.from('waitlist_entries').insert({
      id, restaurant_id: restaurantId, name: item.name, size: item.size,
      time_added: item.timeAdded, est_wait_time: item.estWaitTime,
      status: item.status, notes: item.notes, phone: item.phone
    })
    if (error) {
      alert('The waitlist entry could not be saved. Please try again.')
      return
    }
    setWaitlist(rows => [{ id, ...item }, ...rows])
  }

  const handleUpdateWaitlistStatus = async (id: string, status: WaitlistItem['status']) => {
    const row = waitlist.find(entry => entry.id === id)
    if (!restaurantId || !row || row.status === status || status === 'Seated') return
    const { data, error } = await supabase.from('waitlist_entries').update({ status })
      .eq('restaurant_id', restaurantId).eq('id', id).eq('status', row.status)
      .select('id').maybeSingle()
    if (error || !data) {
      alert('The waitlist changed or could not be saved. Refresh and try again.')
      return
    }
    setWaitlist(rows => rows.map(entry => entry.id === id ? { ...entry, status } : entry))
  }

  const handleSeatParty = async (waitlistId: string, tableId: string) => {
    if (!restaurantId) throw new Error('Restaurant membership required.')
    const { data, error } = await supabase.rpc('serverai_seat_waitlist', {
      p_restaurant_id: restaurantId, p_waitlist_id: waitlistId, p_table_id: tableId
    }).single<{ waitlist_id: string; table_id: string; guest_name: string }>()
    if (error || !data) {
      await Promise.all([refreshWaitlist.current?.(), refreshTables.current?.()])
      throw new Error('Could not confirm seating. Check the waitlist and table before retrying.')
    }
    setWaitlist(rows => rows.map(row => row.id === data.waitlist_id ? { ...row, status: 'Seated' } : row))
    setTables(rows => rows.map(row => row.id === data.table_id
      ? { ...row, status: 'Occupied', occupied: true, currentGuest: data.guest_name }
      : row))
  }

  // -------------------------
  // GUEST CRM HANDLERS
  // -------------------------

  const handleAddGuest = async (
    guest: Omit<Guest, 'id'>
  ) => {
    if (!restaurantId) {
      alert('Restaurant not found.')
      return
    }

    const guestId = `GST-${crypto.randomUUID()}`

    const { data, error } = await supabase
      .from('guests')
      .insert({
        id: guestId,
        restaurant_id: restaurantId,
        name: guest.name,
        phone: guest.phone,
        email: guest.email,
        visits: guest.visits,
        avg_spend: guest.avgSpend,
        tier: guest.tier,
        preferences: guest.preferences,
        last_visit: guest.lastVisit
      })
      .select()
      .single()

    if (error) {
      console.error(
        'Failed to add guest:',
        error
      )

      alert(
        `Failed to add guest: ${error.message}`
      )

      return
    }

    const newGuest: Guest = {
      ...guest,
      id: data.id
    }

    setGuests(prev => [
      newGuest,
      ...prev
    ])

    alert('Guest added successfully.')
  }

  const handleUpdateGuestPreferences = async (
    id: string,
    preferences: string[]
  ) => {
    if (!restaurantId) {
      alert('Restaurant not found.')
      return
    }

    const { data, error } = await supabase
      .from('guests')
      .update({
        preferences
      })
      .eq('id', id)
      .eq('restaurant_id', restaurantId)
      .select('preferences')
      .maybeSingle()

    if (error || !data) {
      console.error(
        'Failed to update guest preferences:',
        error
      )

      alert('The guest preferences could not be saved. Refresh and try again.')

      return
    }

    setGuests(prev =>
      prev.map(g =>
        g.id === id
          ? {
              ...g,
              preferences
            }
          : g
      )
    )
  }

  // -------------------------
  // STAFF & SIMULATION
  // -------------------------

  const exportTimesheet = async (from: string, through: string) => {
    if (!restaurantId || !manageAttendance || !attendanceTimeZone ||
        !isTimesheetDate(from, new Date(), attendanceTimeZone) ||
        !isTimesheetDate(through, new Date(), attendanceTimeZone) || from > through) {
      throw new Error('Choose a valid attendance date range.')
    }
    const rows: StaffAttendance[] = []
    const pageSize = 200
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from('staff_attendance')
        .select('id,restaurant_id,staff_id,date,status,check_in,check_out')
        .eq('restaurant_id', restaurantId).gte('date', from).lte('date', through)
        .order('date').order('id').range(offset, offset + pageSize - 1)
      if (error) throw error
      rows.push(...data.map(row => ({
        id: row.id, restaurantId: row.restaurant_id, staffId: row.staff_id, date: row.date,
        status: row.status, checkIn: row.check_in, checkOut: row.check_out, notes: null, markedBy: null
      })))
      if (data.length < pageSize) return timesheetCsv(rows, from, through)
    }
  }

  const updateAttendanceTimeZone = async (timeZone: string) => {
    if (!restaurantId || !manageAttendance) throw new Error('Venue management required.')
    venueBusinessDay(new Date(), timeZone)
    const { data, error } = await supabase.from('restaurants')
      .update({ attendance_timezone: timeZone }).eq('id', restaurantId)
      .select('attendance_timezone').single()
    if (error) throw error
    setAttendanceTimeZone(data.attendance_timezone)
  }

  const handleSetStaffAttendance = async (
    staffId: string,
    status: StaffAttendance['status']
  ) => {
    if (!restaurantId || !manageAttendance || !attendanceTimeZone) { alert('Attendance settings are unavailable.'); return }
    const staffMember = staff.find(member => member.id === staffId)
    if (!staffMember) { alert('Staff member not found.'); return }
    const today = venueBusinessDay(new Date(), attendanceTimeZone)
    const now = new Date().toISOString()
    const existingAttendance = staffAttendanceRecord(attendance, staffId, today)
    if (existingAttendance?.checkOut) {
      alert('This business day already has a completed shift.')
      return
    }
    if (existingAttendance?.checkIn && !existingAttendance.checkOut) {
      if (status !== 'Present') alert('Check out the open shift before changing attendance.')
      return
    }
    try {
      let savedAttendance: StaffAttendance
      if (existingAttendance) {
        const updatePayload = status === 'Present'
          ? { status: 'Present', check_in: existingAttendance.checkIn ?? now, check_out: null, marked_by: user?.id ?? null, updated_at: now }
          : { status, check_in: null, check_out: null, marked_by: user?.id ?? null, updated_at: now }
        const { data, error } = await supabase.from('staff_attendance').update(updatePayload).eq('id', existingAttendance.id).eq('restaurant_id', restaurantId).select().single()
        if (error || !data) { console.error('Failed to update staff attendance:', error); alert('Failed to update staff attendance.'); return }
        savedAttendance = { id: data.id, restaurantId: data.restaurant_id, staffId: data.staff_id, date: data.date, checkIn: data.check_in, checkOut: data.check_out, status: data.status, markedBy: data.marked_by, notes: data.notes }
        setAttendance(prev => prev.map(record => record.id === savedAttendance.id ? savedAttendance : record))
      } else {
        const { data, error } = await supabase.from('staff_attendance').insert({ restaurant_id: restaurantId, staff_id: staffId, date: today, check_in: status === 'Present' ? now : null, check_out: null, status, marked_by: user?.id ?? null }).select().single()
        if (error || !data) { console.error('Failed to create staff attendance:', error); alert('Failed to mark staff attendance.'); return }
        savedAttendance = { id: data.id, restaurantId: data.restaurant_id, staffId: data.staff_id, date: data.date, checkIn: data.check_in, checkOut: data.check_out, status: data.status, markedBy: data.marked_by, notes: data.notes }
        setAttendance(prev => [...prev, savedAttendance])
      }
      setStaff(prev => prev.map(member => member.id === staffId ? { ...member, status: status === 'Present' ? 'ON SHIFT' : 'OFF SHIFT' } : member))
    } catch (error) { console.error('Staff attendance error:', error); alert('Something went wrong while updating attendance.') }
  }

  const handleToggleStaffShift = async (staffId: string) => {
    const staffMember = staff.find(member => member.id === staffId)
    if (!staffMember) { alert('Staff member not found.'); return }
    if (staffMember.status === 'ON SHIFT') {
      if (!restaurantId || !manageAttendance || !attendanceTimeZone) { alert('Attendance settings are unavailable.'); return }
      const today = venueBusinessDay(new Date(), attendanceTimeZone)
      const existingAttendance = staffAttendanceRecord(attendance, staffId, today)
      if (!existingAttendance?.checkIn || existingAttendance.checkOut) { alert('No open attendance record found for this shift.'); return }
      const now = new Date().toISOString()
      const { data, error } = await supabase.from('staff_attendance')
        .update({ check_out: now, status: 'Present', marked_by: user?.id ?? null, updated_at: now })
        .eq('id', existingAttendance.id).eq('restaurant_id', restaurantId)
        .eq('check_in', existingAttendance.checkIn).is('check_out', null).select().maybeSingle()
      if (error || !data) { console.error('Failed to check out staff:', error); alert('Failed to mark staff checkout.'); return }
      const updatedAttendance: StaffAttendance = { id: data.id, restaurantId: data.restaurant_id, staffId: data.staff_id, date: data.date, checkIn: data.check_in, checkOut: data.check_out, status: data.status, markedBy: data.marked_by, notes: data.notes }
      setAttendance(prev => prev.map(record => record.id === updatedAttendance.id ? updatedAttendance : record))
      setStaff(prev => prev.map(member => member.id === staffId ? { ...member, status: 'OFF SHIFT' } : member))
      return
    }
    await handleSetStaffAttendance(staffId, 'Present')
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
    return (
      <div className="h-full min-h-screen bg-brand-darkest bg-vignette text-brand-cream antialiased flex flex-col justify-between overflow-x-hidden w-full">
        <main className="relative w-full h-full flex-1 flex flex-col items-center justify-center px-2.5 sm:px-6 lg:px-8 py-4 sm:py-6 max-w-[1600px] mx-auto overflow-hidden">

          <div
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center pointer-events-none z-10"
          >
            <div className="w-[300px] sm:w-[500px] md:w-[850px] h-[200px] sm:h-[350px] bg-emerald-950/20 blur-[90px] sm:blur-[130px] rounded-full" />
          </div>

          <div className="w-full relative z-0 flex flex-col gap-2 sm:gap-3.5 md:gap-4 max-w-[1380px]">

            <div className="grid grid-cols-5 gap-1.5 sm:gap-3.5 md:gap-4 h-[115px] sm:h-[220px] md:h-[275px] lg:h-[305px]">
              {topRowTiles.map((tile, idx) => (
                <MediaTile
                  key={tile.id}
                  tile={tile}
                  rowIndex={0}
                  colIndex={idx}
                />
              ))}
            </div>

            <div className="grid grid-cols-5 gap-1.5 sm:gap-3.5 md:gap-4 h-[115px] sm:h-[220px] md:h-[275px] lg:h-[305px]">
              {bottomRowTiles.map((tile, idx) => (
                <MediaTile
                  key={tile.id}
                  tile={tile}
                  rowIndex={1}
                  colIndex={idx}
                />
              ))}
            </div>

          </div>

          <BrandOverlay />

          <PortalActions
            onOpenPortal={(type) =>
              setActivePortal(type)
            }
          />

        </main>

        {activePortal && (
          <PortalModal
            type={activePortal}
            onClose={() =>
              setActivePortal(null)
            }
          />
        )}
      </div>
    )
  }

  if (!staffRole) {
    return <main className="min-h-screen bg-[#061A16] text-white grid place-items-center px-4">
      <section className="max-w-md space-y-4 text-center">
        <h1 className="text-xl font-bold">Restaurant access unavailable</h1>
        <p>This account needs a restaurant staff assignment to open ServerAI.</p>
        <VenueInvitation reload={reloadProfile} />
        <p className="text-sm text-gray-300">If your manager is onboarding you, share this account ID with them.</p>
        <code className="block break-all text-xs">{user.id}</code>
        <button type="button" onClick={() => void signOut()} className="rounded border border-[#285044] px-4 py-2">
          Sign out
        </button>
      </section>
    </main>
  }

  return (
    <div className="flex h-screen bg-[#061A16] text-white overflow-hidden">

      <Sidebar
        role={staffRole}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onLogout={signOut}
        pendingOrdersCount={
          orders.filter(
            o =>
              o.status ===
              'Pending'
          ).length
        }
        lowStockCount={
          inventory.filter(
            i =>
              i.status ===
                'Critical' ||
              i.status ===
                'Out of Stock'
          ).length
        }
      />

      <div className="flex-1 flex flex-col overflow-hidden">

        <Header
          userName={
            user?.email
              ? user.email.split(
                  '@'
                )[0]
              : 'Julian V.'
          }
          userRole={staffRoleLabels[staffRole]}
          onSearch={
            setSearchQuery
          }
          onToggleAiPanel={floorAccess ? () =>
            setIsAiPanelOpen(
              prev => !prev
            )
          : undefined}
          isAiPanelOpen={
            isAiPanelOpen
          }
        />

        <main className="flex-1 overflow-y-auto p-6">
          {restaurantId && (staffRole === 'admin' || staffRole === 'manager') &&
            <VenueAccess restaurantId={restaurantId} role={staffRole} reload={reloadProfile} />}
          <Suspense fallback={<p role="status" className="p-4 text-sm text-gray-300">Loading workspace…</p>}>

          {/* 1. DASHBOARD */}
          {activeTab ===
            'dashboard' && (
            <DashboardScreen
              forecastRestaurantId={profile?.role === 'admin' || profile?.role === 'manager' ? restaurantId ?? undefined : undefined}
              orders={orders}
              tables={tables}
              staff={staff}
              inventory={inventory}
              insights={insights}
              reservations={reservations}
              attendance={attendance}
              onNavigate={setActiveTab}
              onToggleStaffShift={handleToggleStaffShift}
            />
          )}

          {/* 2. POS & ORDERS */}
          {activeTab ===
            'orders' && (
            <OrderDetailsScreen
              canReverseStock={profile?.role === 'admin' || profile?.role === 'manager'}
              orders={
                orders
              }
              onUpdateOrderStatus={
                handleUpdateOrderStatus
              }
              onCancelOrder={
                handleCancelOrder
              }
              onAlertServer={
                handleAlertServer
              }
            />
          )}

          {/* 3. WAITLIST & TABLES */}
          {activeTab ===
            'tables' && (
            <WaitlistScreen
              anonymousArrival={restaurantId ? { restaurantId, actorId: user.id, onReady: visit => {
                const table = tables.find(row => row.id === visit.table_id);
                if (!table) { alert('The recorded visit table is not loaded. Refresh the floor.'); return; }
                setTables(rows => rows.map(row => row.id === visit.table_id
                  ? { ...row, status: 'Occupied', currentGuest: 'Walk-in party' } : row));
                setOrderPrefill({ customerName: 'Walk-in party', tableNo: table.tableReference,
                  walkinVisitId: visit.id, tableId: visit.table_id });
                setRequestedTab('orders-new');
              } } : undefined}
              waitlist={waitlist}
              onAddWaitlist={
                handleAddWaitlist
              }
              onUpdateWaitlistStatus={
                handleUpdateWaitlistStatus
              }
              onSeatParty={
                handleSeatParty
              }
              onStartTableOrder={async tableId => {
                const table = tables.find(row => row.id === tableId)
                if (table?.occupied && table.tableReference && canOpenWorkspaceTab(staffRole, 'orders-new')) {
                  const seated = reservations.filter(row => row.status === 'Seated' && row.tableNo === table.id)
                  if (seated.length > 1) {
                    alert('Multiple seated reservations use this table. Open the correct reservation before ordering.')
                    return
                  }
                  const reservation = seated[0]
                  if (reservation) {
                    setOrderPrefill({ customerName: reservation.guestName, tableNo: table.tableReference,
                      reservationId: reservation.id, tableId: table.id })
                  } else {
                    const { data, error } = await supabase.rpc('serverai_walkin_visit_for_table',
                      { p_venue: restaurantId, p_table: table.id })
                    if (error || !data?.id) {
                      alert('A persistent walk-in visit could not be confirmed. Refresh the floor or ask your administrator.')
                      return
                    }
                    setOrderPrefill({ customerName: data.guest_name, tableNo: table.tableReference,
                      walkinVisitId: data.id, tableId: table.id })
                  }
                  setRequestedTab('orders-new')
                }
              }}
              onManageWalkin={async (tableId, action, target) => {
                const { data: visit, error } = await supabase.rpc('serverai_walkin_visit_for_table',
                  { p_venue: restaurantId, p_table: tableId })
                if (error || !visit?.id) {
                  alert('No persistent walk-in visit could be confirmed for this table.')
                  return
                }
                if (!window.confirm(`Confirm ${action === 'move' ? 'moving' : action === 'completed' ? 'completing' : 'cancelling'} the walk-in for ${visit.guest_name}?`)) return
                const result = await supabase.rpc('serverai_change_walkin_visit', {
                  p_venue: restaurantId, p_visit: visit.id, p_revision: visit.revision,
                  p_action: action, p_table: target ?? null
                })
                await Promise.all([refreshTables.current?.(), refreshWaitlist.current?.()])
                if (result.error || !result.data) alert('The visit could not be confirmed. Review the updated floor and linked orders.')
              }}
              orders={orders}
              tables={tables}
            />
          )}

          {/* 4. KITCHEN DISPLAY */}
          {activeTab ===
            'kitchen' && (
            <KitchenDisplayScreen
              orders={orders}
              staff={staff}
              attendance={attendance}
              userRole={profile?.role ?? 'staff'}
              feedError={kitchenFeedError}
              onRefreshTickets={() => void refreshOrders.current?.()}
              onCompleteItem={handleCompleteKitchenItem}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onToggleStaffShift={handleToggleStaffShift}
              onSetStaffAttendance={handleSetStaffAttendance}
              onExportTimesheet={exportTimesheet}
              attendanceTimeZone={attendanceTimeZone ?? defaultVenueTimeZone}
              attendanceSettingsReady={attendanceTimeZone !== null}
              onUpdateAttendanceTimeZone={updateAttendanceTimeZone}
            />
          )}

          {/* 5. RESERVATIONS */}
          {activeTab ===
            'reservations' && (
            <ReservationsScreen
              reservations={
                reservations
              }
              onSeatReservation={id => updateReservationStatus(id, 'Seated')}
              onCancelReservation={id => updateReservationStatus(id, 'Cancelled')}
              onCompleteReservation={id => updateReservationStatus(id, 'Completed')}
              onStartReservationOrder={id => {
                const reservation = reservations.find(row => row.id === id && row.status === 'Seated')
                const table = tables.find(row => row.id === reservation?.tableNo)
                if (!reservation || !table?.tableReference) {
                  alert('The seated reservation has no verified table. Refresh before opening POS.')
                  return
                }
                setOrderPrefill({ customerName: reservation.guestName, tableNo: table.tableReference,
                  reservationId: reservation.id, tableId: table.id })
                setRequestedTab('orders-new')
              }}
              onAddReservation={
                handleAddReservation
              }
            />
          )}

          {/* 6. MENU */}
          {activeTab ===
            'menu' && (
            <MenuScreen
              restaurantId={restaurantId}
              inventory={inventory}
              menuItems={
                menuItems
              }
              onAddMenuItem={
                handleAddMenuItem
              }
              onToggleAvailability={
                handleToggleAvailability
              }
              onUpdatePrice={
                handleUpdatePrice
              }
            />
          )}

          {/* 7. INVENTORY */}
          {activeTab ===
            'inventory' && (
            <InventoryScreen
              reportRestaurantId={profile?.role === 'admin' || profile?.role === 'manager' ? restaurantId ?? undefined : undefined}
              inventory={
                inventory
              }
              onRestockItem={
                handleRestockItem
              }
              onPlacePurchaseOrder={
                handlePlacePurchaseOrder
              }
              assetValue={
                inventoryAssetValue
              }
              purchases={purchaseQueue?.restaurantId === restaurantId ? purchaseQueue.rows : []}
              onReceivePurchase={profile?.role === 'admin' || profile?.role === 'manager' ? handleReceivePurchase : undefined}
              onConfirmDeliveryDate={manageAttendance && restaurantId ? async (purchaseId, date) => {
                const { error } = await supabase.rpc('serverai_confirm_purchase_delivery_date', {
                  p_restaurant: restaurantId, p_purchase: purchaseId, p_expected: date
                })
                if (error) throw error
              } : undefined}
              onReconcileStock={profile?.role === 'admin' || profile?.role === 'manager' ? handleReconcileStock : undefined}
            />
          )}

          {/* 8. GUEST RELATIONS */}
          {activeTab ===
            'guests' && (
            <GuestRelationsScreen
              guestLoad={guestLoad}
              insightsVenue={manageAttendance ? restaurantId ?? undefined : undefined}
              guests={
                guests
              }
              onAddGuest={
                handleAddGuest
              }
              onUpdateGuestPreferences={
                handleUpdateGuestPreferences
              }
            />
          )}

          {/* 9. INTELLIGENCE */}
          {activeTab ===
            'intelligence' && (
            <IntelligenceScreen
              inventory={inventory}
              reservations={reservations}
              forecastRestaurantId={staffRole === 'admin' || staffRole === 'manager' ? restaurantId ?? undefined : undefined}
              onOpenInventory={() => setActiveTab('inventory')}
              onPurchaseCreated={() => setPurchaseQueueRevision(revision => revision + 1)}
            />
          )}

          {/* 10. NEW ORDER / POS */}
          {(
            activeTab ===
              'orders-new' ||
            activeTab ===
              'new-order'
          ) && (
            <NewOrderScreen
              prefill={orderPrefill}
              ticketScope={`${restaurantId}:${user.id}`}
              tableReferences={[...new Set(tables.map(table => table.tableReference).filter(Boolean))]}
              onConfirmOrder={confirmPendingOrder}
              menuItems={
                menuItems
              }
              onAddOrder={
                handleAddOrder
              }
              onNavigate={
                setActiveTab
              }
              onAddMenuItem={
                staffRole === 'staff' ? undefined : handleAddMenuItem
              }
              onUpdateMenuItem={
                staffRole === 'staff' ? undefined : handleUpdateMenuItem
              }
            />
          )}

          </Suspense>
        </main>
      </div>

      {/* AI COPILOT DRAWER */}
      {isAiPanelOpen && (
        <Suspense fallback={null}>
        <AiCopilotPanel
          inventory={inventory}
          tables={tables}
          waitlist={waitlist}
          onClose={() =>
            setIsAiPanelOpen(
              false
            )
          }
          onNavigate={tab => {
            setActiveTab(
              tab
            )
            setIsAiPanelOpen(
              false
            )
          }}
          onTriggerProcure={() => {
            setActiveTab(
              'inventory'
            )
            setIsAiPanelOpen(
              false
            )
          }}
        />
        </Suspense>
      )}

    </div>
  )
}
