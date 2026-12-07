import { useState } from 'react';
import { 
  ClipboardList, 
  Clock, 
  MapPin, 
  User, 
  DollarSign, 
  Download,
  Ban, 
  Bell, 
  Check, 
  ChevronRight,
  Sparkles,
  CheckCircle,
  FileText
} from 'lucide-react';
import { Order } from '../types';

function downloadOrderSummary(order: Order) {
  const summary = [
    'HAYSA order summary',
    `Order: ${order.id}`,
    `Table: ${order.tableNo}`,
    `Server: ${order.waiterName}`,
    `Order status: ${order.status}`,
    `Recorded payment status: ${order.paymentStatus}`,
    '',
    ...order.items.map(item => `${item.quantity} × ${item.name} @ INR ${item.price.toFixed(2)}`),
    '',
    `Saved order total: INR ${order.total.toFixed(2)}`,
  ].join('\n');
  const url = URL.createObjectURL(new Blob([summary], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `order-${order.id.replace(/[^a-zA-Z0-9_-]/g, '-')}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

interface OrderDetailsScreenProps {
  orders: Order[];
  canReverseStock: boolean;
  onUpdateOrderStatus: (orderId: string, status: Order['status']) => void;
  onCancelOrder: (orderId: string) => void;
  onAlertServer: (orderId: string, waiterName: string) => void;
}

export default function OrderDetailsScreen({
  orders,
  canReverseStock,
  onUpdateOrderStatus,
  onCancelOrder,
  onAlertServer
}: OrderDetailsScreenProps) {
  const [selectedOrderId, setSelectedOrderId] = useState<string>(orders[0]?.id || '');
  const [filter, setFilter] = useState<Order['status'] | 'All'>('All');

  const selectedOrder = orders.find(o => o.id === selectedOrderId) || orders[0];

  const filteredOrders = orders.filter(o => {
    if (filter === 'All') return true;
    return o.status === filter;
  });

  const getStatusColor = (status: Order['status']) => {
    switch (status) {
      case 'Pending': return 'bg-amber-500/10 border-amber-500/30 text-amber-500';
      case 'Preparing': return 'bg-sky-500/10 border-sky-500/30 text-sky-400';
      case 'Ready': return 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400';
      case 'Served': return 'bg-gray-500/10 border-gray-500/30 text-gray-400';
    }
  };

  const getStatusStepIndex = (status: Order['status']) => {
    switch (status) {
      case 'Pending': return 1;
      case 'Preparing': return 2;
      case 'Ready': return 3;
      case 'Served': return 4;
    }
  };

  const handleBumpStatus = (order: Order) => {
    if (order.status === 'Pending') {
      onUpdateOrderStatus(order.id, 'Preparing');
    } else if (order.status === 'Preparing') {
      onUpdateOrderStatus(order.id, 'Ready');
    } else if (order.status === 'Ready') {
      onUpdateOrderStatus(order.id, 'Served');
    }
  };

  return (
    <div id="orders_page_container" className="h-[calc(100vh-80px)] flex animate-fade-in select-none selection:bg-[#E6B94F] selection:text-black">
      {/* Left Panel: Live Order Feed */}
      <div id="orders_list_panel" className="w-[380px] border-r border-[#285044]/40 flex flex-col h-full bg-[#0A211B]">
        <div className="p-5 border-b border-[#285044]/40 space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="font-sans font-bold text-white text-base tracking-tight">Active Orders</h3>
            <span className="font-mono text-[10px] text-gray-500 uppercase tracking-widest">{filteredOrders.length} tickets</span>
          </div>

          {/* Tab Filter */}
          <div className="flex flex-wrap gap-1 bg-[#123127] p-1 rounded-lg">
            {(['All', 'Pending', 'Preparing', 'Ready', 'Served'] as const).map((opt) => (
              <button
                key={opt}
                onClick={() => setFilter(opt)}
                className={`flex-1 text-[10px] font-mono font-bold py-1.5 px-2 rounded cursor-pointer transition-colors text-center ${
                  filter === opt 
                    ? 'bg-[#E6B94F] text-[#0A211B]' 
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {opt.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Tickets Feed scrollable */}
        <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-[#285044]/30">
          {filteredOrders.length === 0 ? (
            <div className="p-8 text-center text-gray-500 font-sans text-xs">
              No orders found in {filter} status.
            </div>
          ) : (
            filteredOrders.map((ord) => {
              const isSelected = selectedOrder?.id === ord.id;
              return (
                <button
                  key={ord.id}
                  onClick={() => setSelectedOrderId(ord.id)}
                  className={`w-full text-left p-5 transition-colors block cursor-pointer ${
                    isSelected 
                      ? 'bg-[#16382E]/60 border-l-4 border-[#E6B94F]' 
                      : 'hover:bg-[#102A24]/30'
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="font-mono text-xs font-bold text-[#E6B94F]">{ord.id}</span>
                      <h4 className="font-sans font-semibold text-white text-sm mt-1">{ord.customerName}</h4>
                    </div>
                    <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded border ${getStatusColor(ord.status)}`}>
                      {ord.status.toUpperCase()}
                    </span>
                  </div>

                  <div className="mt-3 flex justify-between text-[11px] text-gray-400 font-mono">
                    <span className="flex items-center gap-1"><MapPin size={12} /> {ord.tableNo}</span>
                    <span className="flex items-center gap-1"><Clock size={12} /> {ord.time}</span>
                    <span className="text-white font-bold">₹{ord.total.toLocaleString()}</span>
                  </div>

                  <div className="mt-2.5 text-[11px] text-gray-500 truncate font-sans italic">
                    {ord.items.map(i => `${i.quantity}x ${i.name}`).join(', ')}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Panel: Active Order Ticket Detail (Screen 4 Style) */}
      <div id="order_detail_panel" className="flex-1 overflow-y-auto custom-scrollbar p-8 bg-[#071612]/40 flex flex-col justify-between">
        {selectedOrder ? (
          <div className="space-y-6">
            {/* Ticket Header block */}
            <div className="flex justify-between items-start border-b border-[#285044]/40 pb-5">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-lg font-black text-[#E6B94F] tracking-tight">{selectedOrder.id}</span>
                  <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded border uppercase ${getStatusColor(selectedOrder.status)}`}>
                    {selectedOrder.status}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-6 text-xs text-gray-400 mt-2 font-mono">
                  <span className="flex items-center gap-1.5"><User size={14} className="text-[#E6B94F]" /> Customer: <strong className="text-white">{selectedOrder.customerName}</strong></span>
                  <span className="flex items-center gap-1.5"><MapPin size={14} className="text-[#E6B94F]" /> Table: <strong className="text-white">{selectedOrder.tableNo}</strong></span>
                  <span className="flex items-center gap-1.5"><ClipboardList size={14} className="text-[#E6B94F]" /> Server: <strong className="text-white">{selectedOrder.waiterName}</strong></span>
                </div>
              </div>

              {/* Status control buttons */}
              <div className="flex items-center gap-2">
                {['Pending', 'Preparing', 'Ready'].includes(selectedOrder.status) && (
                  <button
                    onClick={() => handleBumpStatus(selectedOrder)}
                    className="px-4 py-2 bg-[#E6B94F] hover:bg-[#C99B35] text-black text-xs font-mono font-bold rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors shadow-md shadow-[#E6B94F]/5"
                  >
                    <Check size={14} strokeWidth={3} />
                    <span>BUMP TO {selectedOrder.status === 'Pending' ? 'PREPARING' : selectedOrder.status === 'Preparing' ? 'READY' : 'SERVED'}</span>
                  </button>
                )}
                <button
                  onClick={() => onAlertServer(selectedOrder.id, selectedOrder.waiterName)}
                  className="p-2 bg-[#123127] hover:bg-[#285044] border border-[#285044]/80 rounded-lg text-gray-400 hover:text-white transition-colors cursor-pointer"
                  title="Alert Server"
                >
                  <Bell size={15} />
                </button>
              </div>
            </div>

            {/* Preparation Progression Timeline */}
            <div className="bg-[#123127]/90 border border-[#285044]/60 p-5 rounded-xl">
              <h4 className="text-xs font-mono font-bold text-gray-400 uppercase tracking-wider mb-4">Preparation Progression Flow</h4>
              <div className="relative flex items-center justify-between px-2">
                {/* Horizontal progress bar background */}
                <div className="absolute left-6 right-6 h-1 bg-[#1B4035] -translate-y-2 z-0"></div>
                <div 
                  className="absolute left-6 h-1 bg-[#E6B94F] -translate-y-2 z-0 transition-all duration-500"
                  style={{ width: `${((getStatusStepIndex(selectedOrder.status) - 1) / 3) * 100}%` }}
                ></div>

                {/* Progress Steps */}
                {[
                  { step: 'Received', time: selectedOrder.timeline.received },
                  { step: 'Preparing', time: selectedOrder.timeline.preparing || '--:--' },
                  { step: 'Ready', time: selectedOrder.timeline.ready || '--:--' },
                  { step: 'Served', time: selectedOrder.timeline.served || '--:--' }
                ].map((item, idx) => {
                  const stepIndex = idx + 1;
                  const currentStep = getStatusStepIndex(selectedOrder.status);
                  const isCompleted = currentStep >= stepIndex;
                  const isActive = currentStep === stepIndex;

                  return (
                    <div key={idx} className="flex flex-col items-center relative z-10">
                      <div 
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-bold border transition-colors ${
                          isCompleted 
                            ? 'bg-[#E6B94F] text-[#0A211B] border-[#E6B94F]' 
                            : 'bg-[#123127] text-gray-500 border-[#285044]'
                        } ${isActive ? 'ring-4 ring-[#E6B94F]/10' : ''}`}
                      >
                        {isCompleted && currentStep > stepIndex ? <Check size={12} strokeWidth={3} /> : stepIndex}
                      </div>
                      <span className={`text-[10px] font-mono font-bold mt-2 ${isCompleted ? 'text-white' : 'text-gray-500'}`}>{item.step}</span>
                      <span className="text-[9px] font-mono text-gray-500 mt-0.5">{item.time}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Special Instructions block */}
            {selectedOrder.specialInstructions && (
              <div className="bg-[#1C160F] border border-[#3E2F1F] p-4.5 rounded-xl flex gap-3.5">
                <span className="w-8 h-8 rounded-lg bg-[#E6B94F]/10 text-[#E6B94F] flex items-center justify-center shrink-0">
                  <Sparkles size={16} />
                </span>
                <div>
                  <h4 className="text-xs font-mono font-bold text-[#E6B94F] uppercase tracking-wider">Chef Special Instructions</h4>
                  <p className="text-xs text-gray-300 leading-relaxed mt-1">{selectedOrder.specialInstructions}</p>
                </div>
              </div>
            )}

            {/* Items table */}
            <div className="bg-[#123127]/90 border border-[#285044]/60 rounded-xl overflow-hidden">
              <div className="p-4 bg-[#1B4035]/40 border-b border-[#285044]/40 flex justify-between text-xs font-mono font-bold text-gray-400 uppercase tracking-wider">
                <span>Ordered Item</span>
                <div className="flex gap-16">
                  <span className="w-16 text-center">Qty</span>
                  <span className="w-20 text-right">Price</span>
                  <span className="w-24 text-right">Total</span>
                </div>
              </div>

              <div className="divide-y divide-[#285044]/30">
                {selectedOrder.items.map((item, idx) => (
                  <div key={idx} className="p-4 flex justify-between items-center text-xs font-sans">
                    <span className="text-gray-200 font-semibold">{item.name}</span>
                    <div className="flex gap-16 font-mono text-gray-300">
                      <span className="w-16 text-center text-white font-semibold">{item.quantity}</span>
                      <span className="w-20 text-right">₹{item.price}</span>
                      <span className="w-24 text-right text-white font-semibold">₹{(item.price * item.quantity).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Cost Summary ticket details */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              <div className="p-5 bg-[#123127]/40 border border-[#285044]/40 rounded-xl space-y-2.5 text-xs font-mono">
                <div className="flex justify-between font-sans text-sm font-bold pt-1 text-[#E6B94F]">
                  <span>Saved order total:</span>
                  <span className="font-mono text-base">₹{selectedOrder.total.toFixed(2)}</span>
                </div>
              </div>

              <div className="p-5 bg-[#123127]/40 border border-[#285044]/40 rounded-xl flex flex-col justify-between">
                <div>
                  <span className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider block">Payment Details</span>
                  <div className="mt-3 flex items-center justify-between text-xs font-mono">
                    <span className="text-gray-400">Payment Status:</span>
                    <span className={`font-bold px-2 py-0.5 rounded ${
                      selectedOrder.paymentStatus === 'Paid' 
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                        : 'bg-red-500/10 text-red-400 border border-red-500/20'
                    }`}>
                      {selectedOrder.paymentStatus.toUpperCase()}
                    </span>
                  </div>
                  {selectedOrder.paymentMethod && (
                    <div className="mt-2.5 flex items-center justify-between text-xs font-mono">
                      <span className="text-gray-400">Payment Method:</span>
                      <span className="text-white font-medium">{selectedOrder.paymentMethod}</span>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 mt-4 md:mt-0">
                  <button 
                    type="button"
                    onClick={() => downloadOrderSummary(selectedOrder)}
                    className="flex-1 bg-[#1B4035] hover:bg-[#285044] border border-[#285044]/80 text-[10px] font-mono font-bold py-2 rounded flex items-center justify-center gap-1.5 text-white cursor-pointer transition-colors"
                  >
                    <Download size={12} />
                    <span>DOWNLOAD ORDER SUMMARY</span>
                  </button>
                  <button 
                    disabled={selectedOrder.status === 'Cancelled' ||
                      (['Served', 'Completed'].includes(selectedOrder.status) && !canReverseStock)}
                    onClick={() => {
                      const action = ['Served', 'Completed'].includes(selectedOrder.status)
                        ? 'Cancel this ticket and restore the ingredients recorded for it?'
                        : 'Cancel this ticket?';
                      if (!window.confirm(`${action}\nRecorded payment status: ${selectedOrder.paymentStatus}. Refunds are handled separately.`)) return;
                      onCancelOrder(selectedOrder.id);
                    }}
                    className="px-3 bg-red-950/40 hover:bg-red-950/80 border border-red-500/20 text-red-400 rounded flex items-center justify-center cursor-pointer transition-colors"
                    title={['Served', 'Completed'].includes(selectedOrder.status) ? 'Cancel and reverse stock' : 'Cancel ticket'}
                  >
                    <Ban size={13} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center text-gray-500 py-20 font-sans text-sm">
            Select an order from the list to view active preparation details.
          </div>
        )}
      </div>
    </div>
  );
}
