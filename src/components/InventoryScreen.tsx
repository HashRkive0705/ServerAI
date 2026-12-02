import React, { useRef, useState } from 'react'
import {
  PackageOpen,
  AlertTriangle,
  TrendingUp,
  CheckCircle,
  Search,
  Plus,
  ShieldCheck,
  ShoppingCart,
  RefreshCw
} from 'lucide-react'
import { InventoryItem, PendingPurchase } from '../types'
import InventoryReconciliation from './InventoryReconciliation'
import InventoryLots from './InventoryLots'
import SupplierDispatch from './SupplierDispatch'

interface InventoryScreenProps {
  inventory: InventoryItem[]
  reportRestaurantId?: string

  onRestockItem: (
    id: string,
    amount: number
  ) => Promise<void>

  onPlacePurchaseOrder: (
    itemId: string,
    supplier: string,
    qty: number,
    price: number,
    expectedDelivery: string | null
  ) => Promise<void>

  assetValue: number

  purchases: PendingPurchase[]
  onReceivePurchase?: (id: string, quantity: number, requestId: string, lot?: { code: string; expires: string | null }) => Promise<void>
  onConfirmDeliveryDate?: (id: string, date: string) => Promise<void>
  onReconcileStock?: (itemId: string, expected: number, counted: number, note: string, requestId: string) => Promise<void>
}

export default function InventoryScreen({
  inventory,
  reportRestaurantId,
  onRestockItem,
  onPlacePurchaseOrder,
  assetValue,
  purchases,
  onReceivePurchase,
  onConfirmDeliveryDate,
  onReconcileStock
}: InventoryScreenProps) {
  const [countItem, setCountItem] = useState('')
  const [lotCodes, setLotCodes] = useState<Record<string, string>>({})
  const [lotExpiries, setLotExpiries] = useState<Record<string, string>>({})
  const [lotRevision, setLotRevision] = useState(0)
  const [count, setCount] = useState('')
  const [countNote, setCountNote] = useState('')
  const [countResult, setCountResult] = useState('')
  const [countSaving, setCountSaving] = useState(false)
  const [countRequest, setCountRequest] = useState<{ key: string; expected: number; id: string }>()
  const countedItem = inventory.find(item => item.id === countItem)

  async function saveCount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const quantity = Number(count)
    if (!onReconcileStock || !countedItem || !count.trim() || !Number.isFinite(quantity) || quantity < 0 || !countNote.trim()) return
    const key = JSON.stringify([countItem, quantity, countNote.trim()])
    const request = countRequest?.key === key ? countRequest : {
      key, expected: countedItem.currentStock, id: crypto.randomUUID()
    }
    setCountRequest(request)
    setCountSaving(true)
    setCountResult('')
    try {
      await onReconcileStock(countItem, request.expected, quantity, countNote.trim(), request.id)
      setCountRequest(undefined)
      setCount('')
      setCountNote('')
      setCountResult('Physical count recorded.')
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Stock changed.')) {
        setCountRequest(undefined)
        setCount('')
      }
      setCountResult(error instanceof Error ? error.message : 'Could not confirm the physical count.')
    } finally {
      setCountSaving(false)
    }
  }
  const [submitting, setSubmitting] = useState(false)
  const [receiving, setReceiving] = useState<string | null>(null)
  const [receiptError, setReceiptError] = useState('')
  const [deliveryQuantities, setDeliveryQuantities] = useState<Record<string, string>>({})
  const deliveryRequests = useRef(new Map<string, string>())
  const purchaseOrdersCount = purchases.length
  const [
    activeTab,
    setActiveTab
  ] = useState<
    'Dashboard' | 'StockList'
  >('StockList')

  const [
    searchQuery,
    setSearchQuery
  ] = useState('')

  const [
    categoryFilter,
    setCategoryFilter
  ] = useState<
    'All' |
    'Dry Goods' |
    'Fresh Produce' |
    'Dairy' |
    'Spices & Oils'
  >('All')

  // Purchase Order Form state
  const [
    isFormOpen,
    setIsFormOpen
  ] = useState(false)

  const [
    selectedItemId,
    setSelectedItemId
  ] = useState('')

  const [
    orderQty,
    setOrderQty
  ] = useState(50)

  const [
    supplier,
    setSupplier
  ] = useState('')
  const [quotedTotal, setQuotedTotal] = useState('')
  const [expectedDelivery, setExpectedDelivery] = useState('')
  const [deliveryDates, setDeliveryDates] = useState<Record<string, string>>({})
  const [confirmingDelivery, setConfirmingDelivery] = useState(false)
  const [deliveryMessage, setDeliveryMessage] = useState('')

  async function confirmDelivery(id: string) {
    if (!onConfirmDeliveryDate || !deliveryDates[id]) return
    setConfirmingDelivery(true)
    setDeliveryMessage('')
    try {
      await onConfirmDeliveryDate(id, deliveryDates[id])
      setDeliveryMessage('Expected delivery date saved.')
    } catch {
      setDeliveryMessage('Could not save the expected delivery date. Check the date and purchase status.')
    } finally { setConfirmingDelivery(false) }
  }

  const criticalItems =
    inventory.filter(
      i =>
        i.status === 'Critical' ||
        i.status === 'Out of Stock'
    )

  const lowStockItems =
    inventory.filter(
      i => i.status === 'Low Stock'
    )

  const filteredStock =
    inventory.filter(i => {
      const matchesCategory =
        categoryFilter === 'All' ||
        i.category === categoryFilter

      const matchesSearch =
        i.name
          .toLowerCase()
          .includes(
            searchQuery.toLowerCase()
          ) ||
        i.category
          .toLowerCase()
          .includes(
            searchQuery.toLowerCase()
          )

      return (
        matchesCategory &&
        matchesSearch
      )
    })

  const getStatusColor = (
    status: InventoryItem['status']
  ) => {
    switch (status) {
      case 'Critical':
        return 'bg-red-500/10 border-red-500/20 text-red-400'

      case 'Low Stock':
        return 'bg-amber-500/10 border-amber-500/20 text-amber-500'

      case 'In Stock':
        return 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'

      case 'Out of Stock':
        return 'bg-gray-500/15 border-red-500/30 text-red-500 font-bold'

      default:
        return ''
    }
  }

  const handleSupplySubmit = async (receiveNow: boolean) => {

    if (!selectedItemId) {
      alert(
        'Please select an ingredient.'
      )
      return
    }

    if (!orderQty || orderQty <= 0) {
      alert(
        'Please enter a valid restock quantity.'
      )
      return
    }

    const item = inventory.find(
      i => i.id === selectedItemId
    )

    if (!item) {
      alert(
        'Inventory item not found.'
      )
      return
    }

    setSubmitting(true)
    try {
      if (receiveNow) await onRestockItem(selectedItemId, orderQty)
      else {
        if (!supplier.trim() || !quotedTotal || !Number.isFinite(Number(quotedTotal)) || Number(quotedTotal) < 0) {
          alert('Enter the supplier and verified total.')
          return
        }
        await onPlacePurchaseOrder(selectedItemId, supplier.trim(), orderQty, Number(quotedTotal), expectedDelivery || null)
      }

      setIsFormOpen(false)

      setSelectedItemId('')

      setOrderQty(50)
      setSupplier('')
      setQuotedTotal('')
      setExpectedDelivery('')
    } catch (error) {
      console.error(
        'Restock failed:',
        error
      )

      alert(
        receiveNow ? 'Failed to receive stock. Please try again.' : 'Failed to place the order. Please try again.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function receivePurchase(id: string, quantity: number) {
    if (!onReceivePurchase) return
    const code = lotCodes[id]?.trim()
    const expires = lotExpiries[id] || null
    if (expires && !code) {
      setReceiptError('Enter the supplier lot code with its expiry date.')
      return
    }
    const key = JSON.stringify([id, quantity, code, expires])
    const requestId = deliveryRequests.current.get(key) ?? crypto.randomUUID()
    deliveryRequests.current.set(key, requestId)
    setReceiving(id)
    setReceiptError('')
    try {
      await onReceivePurchase(id, quantity, requestId, code ? { code, expires } : undefined)
      deliveryRequests.current.delete(key)
      setLotRevision(revision => revision + 1)
      setLotCodes(previous => ({ ...previous, [id]: '' }))
      setLotExpiries(previous => ({ ...previous, [id]: '' }))
      setDeliveryQuantities(previous => {
        const next = { ...previous }
        delete next[id]
        return next
      })
    } catch (error) {
      setReceiptError(error instanceof Error ? error.message : 'Retry with the same delivery quantity.')
    } finally {
      setReceiving(null)
    }
  }

  return (
    <div
      id="inventory_screen"
      className="space-y-8 animate-fade-in p-8 selection:bg-[#E6B94F] selection:text-black"
    >

      {/* HEADER */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">

        <div>
          <div className="flex items-center gap-2">

            <span className="p-1.5 bg-[#E6B94F]/10 border border-[#E6B94F]/20 text-[#E6B94F] rounded-lg">
              <PackageOpen size={18} />
            </span>

            <span className="font-mono text-xs font-bold text-[#E6B94F] uppercase tracking-wider">
              Inventory OS
            </span>

          </div>

          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Inventory Dashboard & Stocks
          </h2>

          <p className="text-sm text-gray-400 mt-1">
            Predictive ingredient tracking,
            replenishment scheduling,
            and critical kitchen stock limits.
          </p>
        </div>

        {/* VIEW TOGGLE */}
        <div className="bg-[#123127] p-1.5 rounded-xl border border-[#285044]/40 flex gap-2">

          <button
            onClick={() =>
              setActiveTab('Dashboard')
            }
            className={`font-mono text-xs font-bold py-2 px-4 rounded-lg cursor-pointer transition-colors ${
              activeTab === 'Dashboard'
                ? 'bg-[#E6B94F] text-[#0A211B]'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            METRICS DASHBOARD
          </button>

          <button
            onClick={() =>
              setActiveTab('StockList')
            }
            className={`font-mono text-xs font-bold py-2 px-4 rounded-lg cursor-pointer transition-colors ${
              activeTab === 'StockList'
                ? 'bg-[#E6B94F] text-[#0A211B]'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            STOCK LIST
          </button>

        </div>
      </div>

      {/* CRITICAL STOCK ALERT */}
      {criticalItems.length > 0 && (
        <div className="bg-[#2A161F] border border-[#521F32] p-4 rounded-xl flex gap-3.5 items-start">

          <span className="w-8 h-8 rounded-lg bg-red-500/10 text-red-400 flex items-center justify-center shrink-0">
            <AlertTriangle
              size={18}
              className="animate-pulse"
            />
          </span>

          <div>

            <h4 className="text-xs font-mono font-bold text-red-400 uppercase tracking-wider">
              Critical Stock Depletion Alerts
            </h4>

            <p className="text-xs text-gray-300 leading-relaxed mt-1">
              The following ingredients are
              depleted below safety threshold.
              Please replenish immediately to
              prevent menu service blackouts:

              {criticalItems.map(
                (item, idx) => (
                  <span
                    key={item.id}
                    className="text-white font-semibold"
                  >
                    {idx > 0
                      ? ', '
                      : ' '}

                    {item.name} (
                    {item.currentStock}{' '}
                    {item.unit}
                    remaining)
                  </span>
                )
              )}
              .
            </p>

          </div>
        </div>
      )}

      {purchases.length > 0 && (
        <section className="rounded-xl border border-[#285044] bg-[#123127] p-4">
          <h3 className="font-semibold text-white">Awaiting delivery</h3>
          <ul className="mt-2 divide-y divide-[#285044]">
            {purchases.map(purchase => (
              <li key={purchase.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                <span>{inventory.find(item => item.id === purchase.inventory_item_id)?.name ?? purchase.inventory_item_id} · {purchase.quantity} remaining · {purchase.supplier}</span>
                {onConfirmDeliveryDate && <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
                  event.preventDefault()
                  void confirmDelivery(purchase.id)
                }}>
                  <label>Confirmed ETA <input type="date" required value={deliveryDates[purchase.id] ?? ''}
                    disabled={confirmingDelivery}
                    onChange={event => setDeliveryDates(previous => ({ ...previous, [purchase.id]: event.target.value }))}
                    className="rounded border border-[#285044] bg-[#081A15] p-1" />
                  </label>
                  <button disabled={confirmingDelivery} className="rounded border border-[#285044] px-2 py-1 text-[#E6B94F]">Confirm date</button>
                </form>}
                {onReceivePurchase && (
                  <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
                    event.preventDefault()
                    void receivePurchase(purchase.id, Number(deliveryQuantities[purchase.id] ?? purchase.quantity))
                  }}>
                    <label className="flex items-center gap-1">
                      Received
                      <input type="number" step="any" min="0" max={purchase.quantity} required
                        className="w-20 rounded border border-[#285044] bg-[#081A15] p-1"
                        value={deliveryQuantities[purchase.id] ?? purchase.quantity}
                        disabled={receiving !== null}
                        onChange={event => setDeliveryQuantities(previous => ({ ...previous, [purchase.id]: event.target.value }))} />
                    </label>
                    <label className="flex items-center gap-1">Lot code
                      <input value={lotCodes[purchase.id] ?? ''} maxLength={120} disabled={receiving !== null}
                        onChange={event => setLotCodes(previous => ({ ...previous, [purchase.id]: event.target.value }))}
                        className="w-24 rounded border border-[#285044] bg-[#081A15] p-1" placeholder="If available" />
                    </label>
                    <label className="flex items-center gap-1">Expiry
                      <input type="date" value={lotExpiries[purchase.id] ?? ''} disabled={receiving !== null}
                        onChange={event => setLotExpiries(previous => ({ ...previous, [purchase.id]: event.target.value }))}
                        className="rounded border border-[#285044] bg-[#081A15] p-1" />
                    </label>
                    <button disabled={receiving !== null || Number(deliveryQuantities[purchase.id] ?? purchase.quantity) <= 0}
                      className="rounded border border-[#285044] px-3 py-1 text-[#E6B94F]">
                      {receiving === purchase.id ? 'Receiving…' : 'Record delivery'}
                    </button>
                  </form>
                )}
                {reportRestaurantId && <SupplierDispatch restaurantId={reportRestaurantId} purchaseId={purchase.id} />}
              </li>
            ))}
          </ul>
          {receiptError && <p role="status" className="text-sm text-amber-400">{receiptError}</p>}
          {deliveryMessage && <p role="status" className="text-sm">{deliveryMessage}</p>}
        </section>
      )}

      {reportRestaurantId && <InventoryReconciliation restaurantId={reportRestaurantId} />}
      {reportRestaurantId && <InventoryLots restaurantId={reportRestaurantId} inventory={inventory} revision={lotRevision} />}

      {onReconcileStock && inventory.length > 0 && (
        <details className="rounded-xl border border-[#285044] bg-[#123127] p-4">
          <summary className="cursor-pointer font-semibold text-white">Reconcile physical stock</summary>
          <form onSubmit={saveCount} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
            <label className="grid gap-1">Ingredient
              <select required value={countItem} disabled={countSaving} onChange={event => setCountItem(event.target.value)}
                className="rounded border border-[#285044] bg-[#081A15] p-2">
                <option value="">Choose an ingredient</option>
                {inventory.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1">
              {countedItem ? `Physical quantity (${countedItem.unit})` : 'Physical quantity'}
              <input required type="number" min="0" step="any" value={count} disabled={countSaving}
                onChange={event => setCount(event.target.value)} className="w-36 rounded border border-[#285044] bg-[#081A15] p-2" />
            </label>
            <label className="grid gap-1">Count note
              <input required maxLength={500} value={countNote} disabled={countSaving}
                onChange={event => setCountNote(event.target.value)} className="rounded border border-[#285044] bg-[#081A15] p-2" />
            </label>
            <button disabled={countSaving || !countedItem} className="rounded bg-[#E6B94F] p-2 text-black">
              {countSaving ? 'Recording…' : 'Record count'}
            </button>
            {countedItem && <p className="basis-full">Recorded stock {countedItem.currentStock} {countedItem.unit}</p>}
            {countResult && <p role="status" className="basis-full">{countResult}</p>}
          </form>
        </details>
      )}

      {/* PURCHASE ORDER FORM */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-[#061A16]/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">

          <div className="bg-[#0D2821] border border-[#285044] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">

            <h3 className="font-sans font-bold text-white text-base tracking-tight flex items-center gap-2 border-b border-[#285044]/60 pb-3">

              <ShoppingCart
                size={16}
                className="text-[#E6B94F]"
              />

              Procurement Requisition Form

            </h3>

            <form
              onSubmit={event => { event.preventDefault(); void handleSupplySubmit(false) }}
              className="space-y-4"
            >

              <div>

                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">
                  Select Ingredient
                </label>

                <select
                  value={
                    selectedItemId
                  }
                  onChange={e =>
                    setSelectedItemId(
                      e.target.value
                    )
                  }
                  required
                  className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                >

                  <option value="">
                    -- Select stock --
                  </option>

                  {inventory.map(
                    item => (
                      <option
                        key={item.id}
                        value={item.id}
                      >
                        {item.name} (
                        Current:{' '}
                        {
                          item.currentStock
                        }{' '}
                        {
                          item.unit
                        }
                        )
                      </option>
                    )
                  )}

                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">

                <div>

                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">
                    Order Quantity
                  </label>

                  <input
                    type="number"
                    min="1"
                    required
                    value={
                      orderQty
                    }
                    onChange={e =>
                      setOrderQty(
                        Number(
                          e.target.value
                        )
                      )
                    }
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />

                </div>

                <div>

                  <label className="block text-xs text-gray-300">Supplier
                    <input required value={supplier} maxLength={120} onChange={e => setSupplier(e.target.value)}
                      className="mt-1 w-full rounded border border-[#285044] bg-[#123127] p-2 text-white" />
                  </label>
                  <label className="mt-2 block text-xs text-gray-300">Verified total (₹)
                    <input required type="number" min="0" step="0.01" value={quotedTotal} onChange={e => setQuotedTotal(e.target.value)}
                      className="mt-1 w-full rounded border border-[#285044] bg-[#123127] p-2 text-white" />
                  </label>
                  <label className="mt-2 block text-xs text-gray-300">Expected delivery, if confirmed
                    <input type="date" value={expectedDelivery} onChange={e => setExpectedDelivery(e.target.value)}
                      className="mt-1 w-full rounded border border-[#285044] bg-[#123127] p-2 text-white" />
                  </label>

                </div>
              </div>

              <div className="flex gap-2.5 pt-2">

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 bg-[#E6B94F] hover:bg-[#C99B35] text-black font-semibold text-xs font-mono py-2.5 rounded-lg cursor-pointer transition-colors text-center"
                >
                  PLACE PURCHASE ORDER
                </button>
                <button type="button" disabled={submitting}
                  className="rounded border border-[#285044] px-3 text-xs text-[#E6B94F]"
                  onClick={() => void handleSupplySubmit(true)}>
                  Record manual receipt
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setIsFormOpen(
                      false
                    )
                  }
                  className="px-4 bg-[#123127] hover:bg-[#1F4639] border border-[#285044] text-gray-400 hover:text-white font-mono text-xs rounded-lg cursor-pointer transition-colors"
                >
                  CANCEL
                </button>

              </div>

            </form>
          </div>
        </div>
      )}

      {/* DASHBOARD */}
      {activeTab === 'Dashboard' ? (

        <div className="space-y-8 animate-fade-in">

          {/* KPI ROW */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

            {/* ASSET VALUE */}
            <div className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md">

              <span className="text-[10px] font-mono text-gray-500 uppercase tracking-wider block">
                Est. Asset Value
              </span>

              <h3 className="text-2xl font-bold font-sans text-white mt-2">
                ₹
                {assetValue.toLocaleString(
                  'en-IN'
                )}
              </h3>

              <p className="text-[10px] font-mono text-emerald-400 mt-1">
                Fully capitalized warehouse value
              </p>

            </div>

            {/* PURCHASE ORDERS */}
            <div className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md">

              <span className="text-[10px] font-mono text-gray-500 uppercase tracking-wider block">
                Outstanding POs
              </span>

              <h3 className="text-2xl font-bold font-sans text-white mt-2">
                {purchaseOrdersCount}{' '}
                {
                  purchaseOrdersCount ===
                  1
                    ? 'order'
                    : 'orders'
                }
              </h3>

              <p className="text-[10px] font-mono text-[#E6B94F] mt-1">
                Active purchase orders
              </p>

            </div>

            {/* URGENCIES */}
            <div className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md">

              <span className="text-[10px] font-mono text-red-400 uppercase tracking-wider block">
                Replenishment urgencies
              </span>

              <h3 className="text-2xl font-bold font-sans text-white mt-2">
                {
                  criticalItems.length +
                  lowStockItems.length
                }{' '}
                items
              </h3>

              <p className="text-[10px] font-mono text-red-500 mt-1 uppercase font-bold">
                Depletion risk imminent
              </p>

            </div>

          </div>

          {/* ANALYTICS */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

            {/* USAGE TREND */}
            <div className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-7 flex flex-col justify-between min-h-[340px]">

              <div>

                <h4 className="font-sans font-bold text-white text-sm tracking-tight mb-2">
                  Usage & Waste Trend (Past 30 Days)
                </h4>

                <p className="text-xs text-gray-400 mb-6">
                  Stock burn speed vs. surplus kitchen waste rates
                </p>

                <div className="relative h-44 border-b border-[#285044]/60 pb-3 flex items-end">

                  <svg className="w-full h-full absolute inset-0 z-0">

                    <path
                      d="M0,150 L100,120 L200,140 L300,80 L400,60 L500,40 L600,90 M600,170 L500,170 L400,170 L300,170 L200,170 L100,170 L0,170 Z"
                      fill="url(#grad)"
                      className="opacity-15"
                    />

                    <path
                      d="M0,150 L100,120 L200,140 L300,80 L400,60 L500,40 L600,90"
                      fill="none"
                      stroke="#E6B94F"
                      strokeWidth="2.5"
                    />

                    <defs>
                      <linearGradient
                        id="grad"
                        x1="0%"
                        y1="0%"
                        x2="0%"
                        y2="100%"
                      >
                        <stop
                          offset="0%"
                          stopColor="#E6B94F"
                        />

                        <stop
                          offset="100%"
                          stopColor="transparent"
                        />
                      </linearGradient>
                    </defs>

                  </svg>

                  <div className="absolute inset-x-0 bottom-1 flex justify-between px-2 text-[9px] font-mono text-gray-500">

                    <span>
                      Week 1
                    </span>

                    <span>
                      Week 2
                    </span>

                    <span>
                      Week 3
                    </span>

                    <span>
                      Week 4
                    </span>

                  </div>

                </div>
              </div>

              <div className="pt-2" />

            </div>

            {/* CATEGORY DISTRIBUTION */}
            <div className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-5 flex flex-col justify-between min-h-[340px]">

              <div>

                <h4 className="font-sans font-bold text-white text-sm tracking-tight mb-2">
                  Category Distribution
                </h4>

                <p className="text-xs text-gray-400 mb-6">
                  Warehouse volume distribution by category
                </p>

                <div className="space-y-4.5 font-mono text-xs">

                  <div className="space-y-1.5">

                    <div className="flex justify-between">
                      <span className="text-gray-400">
                        Dry Goods:
                      </span>

                      <span className="text-white">
                        45%
                      </span>
                    </div>

                    <div className="w-full bg-[#1B4035] h-2 rounded-full overflow-hidden">
                      <div className="bg-[#E6B94F] h-full w-[45%]" />
                    </div>

                  </div>

                  <div className="space-y-1.5">

                    <div className="flex justify-between">
                      <span className="text-gray-400">
                        Fresh Produce:
                      </span>

                      <span className="text-white">
                        30%
                      </span>
                    </div>

                    <div className="w-full bg-[#1B4035] h-2 rounded-full overflow-hidden">
                      <div className="bg-sky-400 h-full w-[30%]" />
                    </div>

                  </div>

                  <div className="space-y-1.5">

                    <div className="flex justify-between">
                      <span className="text-gray-400">
                        Dairy:
                      </span>

                      <span className="text-white">
                        15%
                      </span>
                    </div>

                    <div className="w-full bg-[#1B4035] h-2 rounded-full overflow-hidden">
                      <div className="bg-purple-400 h-full w-[15%]" />
                    </div>

                  </div>

                  <div className="space-y-1.5">

                    <div className="flex justify-between">
                      <span className="text-gray-400">
                        Spices & Oils:
                      </span>

                      <span className="text-white">
                        10%
                      </span>
                    </div>

                    <div className="w-full bg-[#1B4035] h-2 rounded-full overflow-hidden">
                      <div className="bg-amber-600 h-full w-[10%]" />
                    </div>

                  </div>

                </div>
              </div>

              <div className="pt-2" />

            </div>

          </div>

        </div>

      ) : (

        /* STOCK LIST */
        <div className="bg-[#123127]/90 border border-[#285044]/80 rounded-xl overflow-hidden shadow-md space-y-0">

          <div className="p-5 border-b border-[#285044]/40 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">

            <div className="relative w-80">

              <span className="absolute left-3 top-2.5 text-gray-500">
                <Search size={14} />
              </span>

              <input
                type="text"
                value={
                  searchQuery
                }
                onChange={e =>
                  setSearchQuery(
                    e.target.value
                  )
                }
                placeholder="Search stock catalog..."
                className="w-full bg-[#102A24]/80 border border-[#285044] rounded-lg py-1.5 pl-9 pr-3 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
              />

            </div>

            <div className="flex gap-1.5 bg-[#123127] p-1 rounded-lg border border-[#285044]/30">

              {(
                [
                  'All',
                  'Dry Goods',
                  'Fresh Produce',
                  'Dairy',
                  'Spices & Oils'
                ] as const
              ).map(opt => (

                <button
                  key={opt}
                  onClick={() =>
                    setCategoryFilter(
                      opt
                    )
                  }
                  className={`text-[10px] font-mono font-bold px-2.5 py-1.5 rounded cursor-pointer transition-colors ${
                    categoryFilter ===
                    opt
                      ? 'bg-[#E6B94F] text-[#0A211B]'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {opt.toUpperCase()}
                </button>

              ))}

            </div>
          </div>

          <div className="overflow-x-auto">

            <table className="w-full text-left border-collapse">

              <thead>

                <tr className="border-b border-[#285044]/40 bg-[#1B4035]/30 font-mono text-[10px] font-bold text-gray-400 uppercase">

                  <th className="p-4 pl-6">
                    SKU / Item Name
                  </th>

                  <th className="p-4">
                    Category
                  </th>

                  <th className="p-4 text-center">
                    In Stock
                  </th>

                  <th className="p-4 text-center">
                    Safety Level
                  </th>

                  <th className="p-4 text-right">
                    Unit Price
                  </th>

                  <th className="p-4 text-center">
                    Status
                  </th>

                  <th className="p-4 pr-6 text-right">
                    Replenishment
                  </th>

                </tr>

              </thead>

              <tbody className="divide-y divide-[#285044]/30 text-xs text-gray-300 font-sans">

                {filteredStock.length === 0 ? (

                  <tr>

                    <td
                      colSpan={7}
                      className="p-8 text-center text-gray-500"
                    >
                      No stock matches found
                      in the warehouse catalog.
                    </td>

                  </tr>

                ) : (

                  filteredStock.map(
                    item => (

                      <tr
                        key={item.id}
                        className="hover:bg-[#102A24]/20 transition-colors"
                      >

                        <td className="p-4 pl-6">

                          <div className="font-semibold text-white">
                            {item.name}
                          </div>

                          <span className="text-[9px] font-mono text-gray-500 block">
                            {item.id}
                          </span>

                        </td>

                        <td className="p-4 font-mono font-medium text-gray-400">
                          {item.category}
                        </td>

                        <td className="p-4 text-center font-mono font-bold text-white">
                          {item.currentStock}{' '}
                          {item.unit}
                        </td>

                        <td className="p-4 text-center font-mono text-gray-400">
                          {item.minStock}{' '}
                          {item.unit}
                        </td>

                        <td className="p-4 text-right font-mono text-white">
                          ₹
                          {item.pricePerUnit.toLocaleString(
                            'en-IN'
                          )}{' '}
                          / {item.unit}
                        </td>

                        <td className="p-4 text-center">

                          <span
                            className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded border uppercase ${getStatusColor(
                              item.status
                            )}`}
                          >
                            {item.status}
                          </span>

                        </td>

                        <td className="p-4 pr-6 text-right">

                          {(
                            item.status ===
                              'Critical' ||
                            item.status ===
                              'Low Stock' ||
                            item.status ===
                              'Out of Stock'
                          ) ? (

                            <button
                              onClick={() => {
                                setSelectedItemId(
                                  item.id
                                )

                                setOrderQty(
                                  Math.max(
                                    item.minStock *
                                      2 -
                                      item.currentStock,
                                    20
                                  )
                                )

                                setIsFormOpen(
                                  true
                                )
                              }}
                              className="px-2.5 py-1 bg-[#E6B94F] hover:bg-[#C99B35] text-black font-bold text-[10px] font-mono rounded cursor-pointer transition-colors flex items-center gap-1.5 ml-auto shadow"
                            >

                              <RefreshCw
                                size={10}
                                className="animate-spin-slow"
                              />

                              <span>
                                RESTOCK
                              </span>

                            </button>

                          ) : (

                            <span className="text-[10px] font-mono text-[#E6B94F] font-medium flex items-center justify-end gap-1 select-none pr-1">

                              <ShieldCheck
                                size={12}
                                className="text-emerald-500"
                              />

                              SECURE

                            </span>

                          )}

                        </td>

                      </tr>

                    )
                  )

                )}

              </tbody>

            </table>

          </div>

        </div>

      )}

    </div>
  )
}
