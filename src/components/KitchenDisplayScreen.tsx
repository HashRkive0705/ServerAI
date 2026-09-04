import { useState } from 'react';
import { ChefHat, Check, Clock, AlertTriangle, MessageSquare, MapPin } from 'lucide-react';
import { Order } from '../types';

interface KitchenDisplayScreenProps {
  orders: Order[];
  onCompleteItem: (orderId: string, itemName: string) => void;
  onUpdateOrderStatus: (orderId: string, status: Order['status']) => void;
}

export default function KitchenDisplayScreen({
  orders,
  onCompleteItem,
  onUpdateOrderStatus
}: KitchenDisplayScreenProps) {
  const activeOrders = orders.filter(o => o.status === 'Preparing' || o.status === 'Pending');

  // Group food items from all preparing orders
  const kitchenItems: {
    orderId: string;
    customerName: string;
    tableNo: string;
    itemName: string;
    quantity: number;
    specialInstructions?: string;
    receivedTime: string;
  }[] = [];

  activeOrders.forEach(order => {
    order.items.forEach(item => {
      kitchenItems.push({
        orderId: order.id,
        customerName: order.customerName,
        tableNo: order.tableNo,
        itemName: item.name,
        quantity: item.quantity,
        specialInstructions: order.specialInstructions,
        receivedTime: order.time
      });
    });
  });

  const getStation = (itemName: string) => {
    const baked = ['Naan', 'Roti', 'Tandoori'];
    const bevDessert = ['Lassi', 'Jamun', 'Coffee'];
    
    if (baked.some(b => itemName.includes(b))) return 'TANDOOR & OVEN';
    if (bevDessert.some(bd => itemName.includes(bd))) return 'BAR & PASTRY';
    return 'HOT LINE CORE';
  };

  const handleBumpToReady = (orderId: string) => {
    onUpdateOrderStatus(orderId, 'Ready');
  };

  return (
    <div id="kitchen_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E2B659] selection:text-black">
      {/* Header Panel */}
      <div className="flex justify-between items-center border-b border-[#202E45]/40 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E2B659]/10 border border-[#E2B659]/20 text-[#E2B659] rounded-lg">
              <ChefHat size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E2B659] uppercase tracking-wider">Back Of House</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Kitchen Display System (KDS)
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Real-time culinary ticket monitoring, prep timers, and station line optimization.
          </p>
        </div>

        <div className="flex gap-4 text-xs font-mono">
          <span className="flex items-center gap-1.5 text-[#E2B659] bg-[#E2B659]/10 px-3 py-1 rounded-full border border-[#E2B659]/30">
            <Clock size={12} /> Live Tick Time: 19:25
          </span>
        </div>
      </div>

      {/* Grid of Station Lanes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Hot Line Core */}
        {['HOT LINE CORE', 'TANDOOR & OVEN', 'BAR & PASTRY'].map((station) => {
          const itemsForStation = kitchenItems.filter(item => getStation(item.itemName) === station);
          return (
            <div key={station} className="bg-[#131B2E]/90 border border-[#202E45]/80 rounded-xl overflow-hidden flex flex-col justify-between min-h-[450px]">
              <div>
                <div className="p-4 bg-[#1A253D]/40 border-b border-[#202E45]/40 flex justify-between items-center">
                  <h4 className="font-mono text-xs font-bold text-[#E2B659] tracking-wider">{station}</h4>
                  <span className="text-[10px] font-mono bg-amber-500/10 text-amber-500 px-2 py-0.5 rounded-full border border-amber-500/20 font-bold uppercase">
                    {itemsForStation.length} items
                  </span>
                </div>

                <div className="p-4 space-y-4 max-h-[420px] overflow-y-auto custom-scrollbar">
                  {itemsForStation.length === 0 ? (
                    <div className="text-center text-gray-500 py-16 text-xs font-sans">
                      Station is quiet. No active items in preparation.
                    </div>
                  ) : (
                    itemsForStation.map((item, idx) => (
                      <div key={idx} className="p-4 bg-[#111827]/50 border border-[#202E45]/40 rounded-xl space-y-3 relative group hover:border-[#E2B659]/30 transition-all">
                        <div className="flex justify-between items-start">
                          <div>
                            <span className="text-[10px] font-mono text-gray-500 font-bold block">{item.orderId}</span>
                            <h5 className="text-sm font-sans font-extrabold text-white mt-0.5">
                              {item.quantity}x <span className="text-[#E2B659]">{item.itemName}</span>
                            </h5>
                          </div>
                          <span className="text-[10px] font-mono font-bold text-gray-400 flex items-center gap-1">
                            <Clock size={10} /> {item.receivedTime}
                          </span>
                        </div>

                        <div className="flex justify-between items-center pt-2.5 border-t border-[#202E45]/30">
                          <span className="text-[10px] font-mono text-gray-400 flex items-center gap-1">
                            <MapPin size={10} /> {item.tableNo}
                          </span>

                          <button
                            onClick={() => onCompleteItem(item.orderId, item.itemName)}
                            className="p-1 px-2.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-black border border-emerald-500/20 rounded text-[9px] font-mono font-bold cursor-pointer transition-colors"
                          >
                            DONE
                          </button>
                        </div>

                        {item.specialInstructions && (
                          <div className="mt-2 text-[10px] font-sans italic text-amber-500/80 bg-amber-500/5 p-2 rounded border border-amber-500/10 flex items-start gap-1.5">
                            <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                            <span>Notes: {item.specialInstructions}</span>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Back of house footer details */}
              <div className="p-4 border-t border-[#202E45]/30 bg-[#080B12]/40 text-[9px] font-mono text-gray-500 uppercase tracking-tight">
                * Complete items sequentially to trigger automated servers dispatch alert.
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Tick Dispatch controller */}
      <div className="bg-[#1C160F] border border-[#3E2F1F] p-4.5 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h4 className="text-xs font-mono font-bold text-[#E2B659] uppercase tracking-wider">Fast-track dispatch runner</h4>
          <p className="text-xs text-gray-300 leading-relaxed mt-1">
            If all dish components are completed, you can manually override the ticket timeline and dispatch instantly.
          </p>
        </div>
        
        <div className="flex gap-2">
          {activeOrders.map(ord => (
            <button
              key={ord.id}
              onClick={() => handleBumpToReady(ord.id)}
              className="px-3 py-1.5 bg-[#E2B659] hover:bg-[#c99a3c] text-black font-semibold font-mono text-[10px] rounded cursor-pointer transition-colors"
            >
              DISPATCH {ord.id}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
