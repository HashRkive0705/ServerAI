import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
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
import { topRowTiles, bottomRowTiles } from './servoraTiles'
import { MediaTile } from './components/servora/MediaTile'
import { BrandOverlay } from './components/servora/BrandOverlay'
import { PortalActions } from './components/servora/PortalActions'
import { PortalModal } from './components/servora/PortalModal'

console.log('SERVORA PORTAL MODAL IMPORTED')

import { PortalType } from './types'

import {
  initialOrders,
  initialReservations,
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
  Reservation,
  AIInsight,
  Staff,
  StaffAttendance
} from './types'

type RestaurantTable = {
  id: string
  tableNumber: number
  capacity: number
  status: 'Occupied' | 'Vacant'
  currentGuest: string
  section: string
}

export default function App() {
  const { user, profile, loading, signOut, restaurantId } = useAuth()

  const [activePortal, setActivePortal] =
    useState<PortalType>(null)

  // -------------------------
  // GLOBAL STATE
  // -------------------------

  const [activeTab, setActiveTab] = useState('dashboard')

  console.log('CURRENT ACTIVE TAB:', activeTab)

  const [orders, setOrders] =
    useState<Order[]>(initialOrders)

  const [reservations, setReservations] =
    useState<Reservation[]>(initialReservations)

  const [inventory, setInventory] =
    useState<InventoryItem[]>([])

  const [tables, setTables] =
    useState<RestaurantTable[]>([])

  const [purchaseOrdersCount, setPurchaseOrdersCount] =
    useState(0)

  const [menuItems, setMenuItems] =
    useState<MenuItem[]>([])

  const [waitlist, setWaitlist] =
    useState<WaitlistItem[]>(initialWaitlist)

  const [guests, setGuests] =
    useState<Guest[]>([])

  const [staff, setStaff] =
  useState<Staff[]>([])

 const [attendance, setAttendance] =
  useState<StaffAttendance[]>([])

  const [insights, setInsights] =
    useState<AIInsight[]>([])

  // -------------------------
  // LOAD AI INSIGHTS
  // -------------------------

  useEffect(() => {
    if (!restaurantId) return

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
  if (!restaurantId) return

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
    if (!restaurantId) return

    const loadAttendance = async () => {
      const today =
        new Date().toISOString().split('T')[0]

      const { data, error } = await supabase
        .from('staff_attendance')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .eq('date', today)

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
          const record = loadedAttendance.find(
            attendanceRecord => attendanceRecord.staffId === member.id
          )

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
  }, [restaurantId])

  const [isSimulating, setIsSimulating] =
    useState(false)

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
  if (!restaurantId) return

  const loadOrders = async () => {
    const { data, error } = await supabase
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
        status
      `)
      .eq('restaurant_id', restaurantId)
      .order('created_at', {
        ascending: false
      })

    if (error) {
      console.error(
        'Failed to load orders:',
        error
      )
      return
    }

    console.log(
      'RAW TABLE DATA:',
      JSON.stringify(
        data?.map(order => ({
          id: order.id,
          tableNumber: order.table_no,
          status: order.status,
          currentGuest: order.customer_name,
        })),
        null,
        2
      )
    )

    const loadedOrders: Order[] =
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
          time: order.time ?? '',
          paymentStatus: 'Unpaid',
          specialInstructions: '',
          timeline: {
            received:
              order.time ??
              new Date().toISOString()
          }
        }
      })

    setOrders(loadedOrders)
  }

  loadOrders()
}, [restaurantId])

  // -------------------------
  // LOAD RESERVATIONS
  // -------------------------

  useEffect(() => {
    if (!restaurantId) return

    const loadReservations = async () => {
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
          phone,
          notes
        `)
        .eq('restaurant_id', restaurantId)
        .order('created_at', {
          ascending: false
        })

      if (error) {
        console.error(
          'Failed to load reservations:',
          error
        )
        return
      }

      const loadedReservations: Reservation[] =
        (data ?? []).map(
          reservation => ({
            id: reservation.id,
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

    loadReservations()
  }, [restaurantId])

  // -------------------------
  // LOAD GUESTS
  // -------------------------

  useEffect(() => {
    if (!restaurantId) return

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
    }

    loadGuests()
  }, [restaurantId])

  // -------------------------
  // MENU LOADING
  // -------------------------

  useEffect(() => {
    if (!restaurantId) return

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

  useEffect(() => {
    if (!restaurantId) return

    async function loadInventory() {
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

    loadInventory()
  }, [restaurantId])

  // -------------------------
  // TABLES LOADING
  // -------------------------

  useEffect(() => {
    if (!restaurantId) return

    async function loadTables() {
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
            tableNumber:
              Number(
                table.table_number
              ),
            capacity:
              Number(
                table.capacity
              ),
            status:
  table.status === 'available'
    ? ('Vacant' as const)
    : ('Occupied' as const),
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

      console.log(
        'BEFORE SET TABLES:',
        JSON.stringify(
          formattedTables,
          null,
          2
        )
      )

      setTables(
        formattedTables
      )

      console.log(
        'ACTUAL TABLE STATUSES:',
        JSON.stringify(
          data?.map(table => ({
            id: table.id,
            tableNumber: table.table_number,
            status: table.status,
           currentGuest: table.current_guest 
          })),
          null,
          2
        )
      )

      console.log(
        'Tables loaded from Supabase:',
        formattedTables
      )
    }

    loadTables()
  }, [restaurantId])

  // -------------------------
  // PURCHASE ORDER COUNT
  // -------------------------

  useEffect(() => {
    if (!restaurantId) return

    async function loadPurchaseOrdersCount() {
      const { count, error } =
        await supabase
          .from('purchase_orders')
          .select('*', {
            count: 'exact',
            head: true
          })
          .eq(
            'restaurant_id',
            restaurantId
          )
          .eq(
            'status',
            'Placed'
          )

      if (error) {
        console.error(
          'Failed to load purchase orders:',
          error
        )
        return
      }

      setPurchaseOrdersCount(
        count ?? 0
      )
    }

    loadPurchaseOrdersCount()
  }, [restaurantId])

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

  const handleUpdateOrderStatus = (
    orderId: string,
    status: Order['status']
  ) => {
    setOrders(prev =>
      prev.map(order => {
        if (
          order.id !== orderId
        ) {
          return order
        }

        const timeNow =
          new Date().toLocaleTimeString(
            [],
            {
              hour: '2-digit',
              minute: '2-digit'
            }
          )

        const timeline = {
          ...order.timeline
        }

        if (
          status === 'Preparing'
        ) {
          timeline.preparing =
            timeNow
        }

        if (
          status === 'Ready'
        ) {
          timeline.ready =
            timeNow
        }

        if (
          status === 'Served'
        ) {
          timeline.served =
            timeNow
        }

        return {
          ...order,
          status,
          timeline
        }
      })
    )
  }

  const handleCancelOrder = (
    orderId: string
  ) => {
    setOrders(prev =>
      prev.map(order =>
        order.id === orderId
          ? {
              ...order,
              status: 'Served'
            }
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

  const handleAddOrder = async (
    customerName: string,
    tableNo: string,
    items: OrderItem[],
    specialInstructions: string
  ) => {
    if (!restaurantId) {
      alert(
        'Restaurant not found.'
      )
      return
    }

    try {
      const total =
        items.reduce(
          (sum, it) =>
            sum +
            it.price *
              it.quantity,
          0
        )

      const timeNow =
        new Date().toLocaleTimeString(
          [],
          {
            hour: '2-digit',
            minute: '2-digit'
          }
        )

      const orderId =
        `ORD-${Math.floor(
          8844 +
            Math.random() *
              200
        )}`

      const { data, error } =
        await supabase
          .from('orders')
          .insert({
            id: orderId,
            restaurant_id:
              restaurantId,
            customer_name:
              customerName,
            table_no:
              tableNo,
            waiter_name:
              'Julian V.',
            items: items,
            total: total,
            time: timeNow,
            status: 'Pending'
          })
          .select()
          .single()

      if (error) {
        console.error(
          'Failed to create order:',
          error
        )

        alert(
          'Failed to create order. Please try again.'
        )

        return
      }

      console.log(
        'Order created in Supabase:',
        data
      )

      const newOrder: Order = {
        id: orderId,
        customerName,
        tableNo,
        waiterName:
          'Julian V.',
        items,
        status: 'Pending',
        total,
        time: timeNow,
        paymentStatus:
          'Unpaid',
        specialInstructions:
          specialInstructions ||
          undefined,
        timeline: {
          received:
            timeNow
        }
      }

      setOrders(prev => [
        newOrder,
        ...prev
      ])

      alert(
        `Order ${orderId} created successfully.`
      )
    } catch (error) {
      console.error(
        'Order creation failed:',
        error
      )

      alert(
        'Failed to create order. Please try again.'
      )
    }
  }

  // -------------------------
  // KITCHEN HANDLER
  // -------------------------

  const handleCompleteKitchenItem = (
    orderId: string,
    name: string
  ) => {
    alert(
      `Kitchen Station completed component ${name} for order ticket ${orderId}.`
    )
  }

  // -------------------------
  // RESERVATION HANDLERS
  // -------------------------

  const handleSeatReservation = (
    reservationId: string
  ) => {
    setReservations(prev =>
      prev.map(reservation =>
        reservation.id ===
        reservationId
          ? {
              ...reservation,
              status:
                'Seated'
            }
          : reservation
      )
    )
  }

  const handleCancelReservation = (
    reservationId: string
  ) => {
    setReservations(prev =>
      prev.map(reservation =>
        reservation.id ===
        reservationId
          ? {
              ...reservation,
              status:
                'Cancelled'
            }
          : reservation
      )
    )
  }

  const handleAddReservation =
    async (
      reservation: Omit<
        Reservation,
        'id'
      >
    ) => {
      console.log(
        'ADD RESERVATION FUNCTION RUNNING',
        reservation
      )

      if (!restaurantId) {
        console.error(
          'Restaurant ID is missing'
        )

        alert(
          'Restaurant not found.'
        )

        return
      }

      const reservationId =
        `RES-${String(
          1000 +
            reservations.length +
            1
        ).padStart(
          4,
          '0'
        )}`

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

        alert(
          `Supabase error: ${error.message}`
        )

        return
      }

      console.log(
        'RESERVATION SAVED:',
        data
      )

      const newReservation:
        Reservation = {
        ...reservation,
        id: data.id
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

  const handleRestockItem =
    async (
      id: string,
      amount: number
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
        !amount ||
        amount <= 0
      ) {
        alert(
          'Please enter a valid restock quantity.'
        )

        throw new Error(
          'Invalid restock quantity.'
        )
      }

      const {
        data: item,
        error: fetchError
      } = await supabase
        .from('inventory_items')
        .select(
          'id, current_stock, min_stock'
        )
        .eq(
          'id',
          id
        )
        .eq(
          'restaurant_id',
          restaurantId
        )
        .single()

      if (
        fetchError ||
        !item
      ) {
        console.error(
          'Failed to find inventory item:',
          fetchError
        )

        alert(
          'Could not find this inventory item.'
        )

        throw new Error(
          'Inventory item not found.'
        )
      }

      const newStock =
        Number(
          item.current_stock
        ) +
        Number(amount)

      const minStock =
        Number(
          item.min_stock
        )

      let newStatus:
        InventoryItem['status']

      if (
        newStock <= 0
      ) {
        newStatus =
          'Out of Stock'
      } else if (
        newStock <=
        minStock
      ) {
        newStatus =
          'Low Stock'
      } else {
        newStatus =
          'In Stock'
      }

      const {
        data: updatedItem,
        error: updateError
      } = await supabase
        .from('inventory_items')
        .update({
          current_stock:
            newStock,
          status:
            newStatus
        })
        .eq(
          'id',
          id
        )
        .eq(
          'restaurant_id',
          restaurantId
        )
        .select(
          'id, current_stock, min_stock, status'
        )
        .single()

      if (
        updateError ||
        !updatedItem
      ) {
        console.error(
          'Failed to restock inventory item:',
          updateError
        )

        alert(
          'Failed to restock item. Please try again.'
        )

        throw new Error(
          'Failed to update inventory.'
        )
      }

      setInventory(prev =>
        prev.map(i =>
          i.id === id
            ? {
                ...i,
                currentStock:
                  Number(
                    updatedItem.current_stock
                  ),
                minStock:
                  Number(
                    updatedItem.min_stock
                  ),
                status:
                  updatedItem.status
              }
            : i
        )
      )

      alert(
        `Successfully restocked ${amount} ${
          inventory.find(
            i => i.id === id
          )?.unit ??
          'units'
        }.`
      )
    }

  const handlePlacePurchaseOrder =
    async (
      itemName: string,
      supplier: string,
      qty: number,
      price: number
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
              i.name ===
              itemName
          )

        if (!item) {
          throw new Error(
            `Inventory item "${itemName}" not found.`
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

        console.log(
          'Purchase order created:',
          data
        )

        setPurchaseOrdersCount(
          prev =>
            prev + 1
        )

        alert(
          `Purchase order placed: ${qty}x ${itemName} from ${supplier}. ` +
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

  const handleUpdateMenuItem = (
    updatedItem: MenuItem
  ) => {
    setMenuItems(prev =>
      prev.map(m =>
        m.id ===
        updatedItem.id
          ? updatedItem
          : m
      )
    )
  }

  // -------------------------
  // WAITLIST HANDLERS
  // -------------------------

  const handleAddWaitlist = (
    item: Omit<
      WaitlistItem,
      'id'
    >
  ) => {
    const newItem:
      WaitlistItem = {
      ...item,
      id: `WLT-${String(
        waitlist.length + 1
      ).padStart(
        2,
        '0'
      )}`
    }

    setWaitlist(prev => [
      newItem,
      ...prev
    ])
  }

  const handleUpdateWaitlistStatus =
    (
      id: string,
      status: WaitlistItem['status']
    ) => {
      setWaitlist(prev =>
        prev.map(w =>
          w.id === id
            ? {
                ...w,
                status
              }
            : w
        )
      )
    }

  const handleSeatParty = (
    waitlistId: string,
    _tableNo?: string
  ) => {
    setWaitlist(prev =>
      prev.map(w =>
        w.id === waitlistId
          ? {
              ...w,
              status: 'Seated'
            }
          : w
      )
    )
  }

  const handleSeatTable = async (
    tableId: string,
    guestName: string
  ) => {
    console.log(
      'HANDLE SEAT TABLE CALLED:',
      tableId,
      guestName
    )

    if (!restaurantId) {
      throw new Error('Restaurant not found.')
    }

    const { error } = await supabase
      .from('tables')
      .update({
        status: 'occupied',
        current_guest: guestName
      })
      .eq('id', tableId)
      .eq('restaurant_id', restaurantId)

    if (error) {
      console.error(
        'Failed to seat table:',
        error
      )
      throw error
    }

    setTables(prev =>
      prev.map(table =>
        table.id === tableId
          ? {
              ...table,
              status: 'Occupied',
              currentGuest: guestName
            }
          : table
      )
    )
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

    const guestId = `GST-${Date.now()}`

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

    const { error } = await supabase
      .from('guests')
      .update({
        preferences
      })
      .eq('id', id)
      .eq('restaurant_id', restaurantId)

    if (error) {
      console.error(
        'Failed to update guest preferences:',
        error
      )

      alert(
        `Failed to update preferences: ${error.message}`
      )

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

 const handleSetStaffAttendance = async (
    staffId: string,
    status: StaffAttendance['status']
  ) => {
    if (!restaurantId) { alert('Restaurant not found.'); return }
    const staffMember = staff.find(member => member.id === staffId)
    if (!staffMember) { alert('Staff member not found.'); return }
    const today = new Date().toISOString().split('T')[0]
    const now = new Date().toISOString()
    const existingAttendance = attendance.find(record => record.staffId === staffId && record.date === today)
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
      if (!restaurantId) { alert('Restaurant not found.'); return }
      const today = new Date().toISOString().split('T')[0]
      const existingAttendance = attendance.find(record => record.staffId === staffId && record.date === today)
      if (!existingAttendance) { alert('No attendance record found for this shift.'); return }
      const now = new Date().toISOString()
      const { data, error } = await supabase.from('staff_attendance').update({ check_out: now, status: 'Present', marked_by: user?.id ?? null, updated_at: now }).eq('id', existingAttendance.id).eq('restaurant_id', restaurantId).select().single()
      if (error || !data) { console.error('Failed to check out staff:', error); alert('Failed to mark staff checkout.'); return }
      const updatedAttendance: StaffAttendance = { id: data.id, restaurantId: data.restaurant_id, staffId: data.staff_id, date: data.date, checkIn: data.check_in, checkOut: data.check_out, status: data.status, markedBy: data.marked_by, notes: data.notes }
      setAttendance(prev => prev.map(record => record.id === updatedAttendance.id ? updatedAttendance : record))
      setStaff(prev => prev.map(member => member.id === staffId ? { ...member, status: 'OFF SHIFT' } : member))
      return
    }
    await handleSetStaffAttendance(staffId, 'Present')
  }
  const handleSimulateRush =
    () => {
      setIsSimulating(
        true
      )

      setTimeout(() => {
        setIsSimulating(
          false
        )
      }, 4000)
    }

  const handleTriggerAction =
    (
      title: string
    ) => {
      alert(
        `ServeAI Action Executed: ${title}`
      )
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

  // -------------------------
  // MAIN APP
  // -------------------------

  return (
    <div className="flex h-screen bg-[#061A16] text-white overflow-hidden">

      <Sidebar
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
          userRole="General Manager"
          onSearch={
            setSearchQuery
          }
          onToggleAiPanel={() =>
            setIsAiPanelOpen(
              prev => !prev
            )
          }
          isAiPanelOpen={
            isAiPanelOpen
          }
        />

        <main className="flex-1 overflow-y-auto p-6">

          {/* 1. DASHBOARD */}
          {activeTab ===
            'dashboard' && (
            <DashboardScreen
              orders={orders}
              staff={staff}
              inventory={inventory}
              insights={insights}
              reservations={reservations}
              attendance={attendance}
              onNavigate={setActiveTab}
              onToggleStaffShift={handleToggleStaffShift}
              onSimulateRush={() => {}}
              isSimulating={false}
            />
          )}

          {/* 2. POS & ORDERS */}
          {activeTab ===
            'orders' && (
            <OrderDetailsScreen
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
              orders={orders}
              tables={tables}
              onSeatTable={
                handleSeatTable
              }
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
              onCompleteItem={(orderId, name) =>
                handleCompleteKitchenItem(orderId, name)
              }
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onToggleStaffShift={handleToggleStaffShift}
              onSetStaffAttendance={handleSetStaffAttendance}
            />
          )}

          {/* 5. RESERVATIONS */}
          {activeTab ===
            'reservations' && (
            <ReservationsScreen
              reservations={
                reservations
              }
              onSeatReservation={
                handleSeatReservation
              }
              onCancelReservation={
                handleCancelReservation
              }
              onAddReservation={
                handleAddReservation
              }
            />
          )}

          {/* 6. MENU */}
          {activeTab ===
            'menu' && (
            <MenuScreen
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
              purchaseOrdersCount={
                purchaseOrdersCount
              }
            />
          )}

          {/* 8. GUEST RELATIONS */}
          {activeTab ===
            'guests' && (
            <GuestRelationsScreen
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
              insights={
                insights
              }
              onTriggerAction={
                handleTriggerAction
              }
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
                handleAddMenuItem
              }
              onUpdateMenuItem={
                handleUpdateMenuItem
              }
            />
          )}

        </main>
      </div>

      {/* AI COPILOT DRAWER */}
      {isAiPanelOpen && (
        <AiCopilotPanel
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
          onTriggerSimulateRush={
            handleSimulateRush
          }
          onTriggerProcure={() => {
            setActiveTab(
              'inventory'
            )
            setIsAiPanelOpen(
              false
            )
          }}
        />
      )}

    </div>
  )
}