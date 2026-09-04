import React, { useState } from 'react';
import { PackageOpen, AlertTriangle, TrendingUp, CheckCircle, Search, Plus, ShieldCheck, ShoppingCart, RefreshCw } from 'lucide-react';
import { InventoryItem } from '../types';

interface InventoryScreenProps {
  inventory: InventoryItem[];
  onRestockItem: (id: string, amount: number) => void;
  onPlacePurchaseOrder: (itemName: string, supplier: string, qty: number, price: number) => void;
}

export default function InventoryScreen({
  inventory,
  onRestockItem,
  onPlacePurchaseOrder
}: InventoryScreenProps) {
  const [activeTab, setActiveTab] = useState<'Dashboard' | 'StockList'>('StockList');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | 'Dry Goods' | 'Fresh Produce' | 'Dairy' | 'Spices & Oils'>('All');

  // Purchase Order Form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState('');
  const [orderQty, setOrderQty] = useState(50);
  const [supplier, setSupplier] = useState('Central Farms Co.');

  const criticalItems = inventory.filter(i => i.status === 'Critical' || i.status === 'Out of Stock');
  const lowStockItems = inventory.filter(i => i.status === 'Low Stock');

  const filteredStock = inventory.filter(i => {
    const matchesCategory = categoryFilter === 'All' || i.category === categoryFilter;
    const matchesSearch = i.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          i.category.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const getStatusColor = (status: InventoryItem['status']) => {
    switch (status) {
      case 'Critical': return 'bg-red-500/10 border-red-500/20 text-red-400';
      case 'Low Stock': return 'bg-amber-500/10 border-amber-500/20 text-amber-500';
      case 'In Stock': return 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400';
      case 'Out of Stock': return 'bg-gray-500/15 border-red-500/30 text-red-500 font-bold';
    }
  };

  const handleRestockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItemId) return;
    const item = inventory.find(i => i.id === selectedItemId);
    if (!item) return;

    // Trigger procurement
    onRestockItem(selectedItemId, orderQty);
    onPlacePurchaseOrder(item.name, supplier, orderQty, item.pricePerUnit * orderQty);
    
    setIsFormOpen(false);
  };

  return (
    <div id="inventory_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E2B659] selection:text-black">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E2B659]/10 border border-[#E2B659]/20 text-[#E2B659] rounded-lg">
              <PackageOpen size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E2B659] uppercase tracking-wider">Inventory OS</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Inventory Dashboard & Stocks
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Predictive ingredient tracking, replenishment scheduling, and critical kitchen stock limits.
          </p>
        </div>

        {/* View Toggle tabs (Dashboard vs Stock List) */}
        <div className="bg-[#131B2E] p-1.5 rounded-xl border border-[#202E45]/40 flex gap-2">
          <button
            onClick={() => setActiveTab('Dashboard')}
            className={`font-mono text-xs font-bold py-2 px-4 rounded-lg cursor-pointer transition-colors ${
              activeTab === 'Dashboard' ? 'bg-[#E2B659] text-[#0B0F19]' : 'text-gray-400 hover:text-white'
            }`}
          >
            METRICS DASHBOARD
          </button>
          <button
            onClick={() => setActiveTab('StockList')}
            className={`font-mono text-xs font-bold py-2 px-4 rounded-lg cursor-pointer transition-colors ${
              activeTab === 'StockList' ? 'bg-[#E2B659] text-[#0B0F19]' : 'text-gray-400 hover:text-white'
            }`}
          >
            STOCK LIST
          </button>
        </div>
      </div>

      {/* Critical Stock Warning Banner (Screen 10 Style) */}
      {criticalItems.length > 0 && (
        <div className="bg-[#2A161F] border border-[#521F32] p-4 rounded-xl flex gap-3.5 items-start">
          <span className="w-8 h-8 rounded-lg bg-red-500/10 text-red-400 flex items-center justify-center shrink-0">
            <AlertTriangle size={18} className="animate-pulse" />
          </span>
          <div>
            <h4 className="text-xs font-mono font-bold text-red-400 uppercase tracking-wider">Critical Stock Depletion Alerts</h4>
            <p className="text-xs text-gray-300 leading-relaxed mt-1">
              The following ingredients are depleted below safety threshold. Please replenish immediately to prevent menu service blackouts:
              {criticalItems.map((item, idx) => (
                <span key={item.id} className="text-white font-semibold">
                  {idx > 0 ? ', ' : ' '}
                  {item.name} ({item.currentStock} {item.unit} remaining)
                </span>
              ))}.
            </p>
          </div>
        </div>
      )}

      {/* Purchase Order Procurement Form */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-[#070A13]/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#0D1322] border border-[#202E45] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h3 className="font-sans font-bold text-white text-base tracking-tight flex items-center gap-2 border-b border-[#202E45]/60 pb-3">
              <ShoppingCart size={16} className="text-[#E2B659]" /> Procurement Requisition Form
            </h3>

            <form onSubmit={handleRestockSubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Select Ingredient</label>
                <select
                  value={selectedItemId}
                  onChange={(e) => setSelectedItemId(e.target.value)}
                  required
                  className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659]"
                >
                  <option value="">-- Select stock --</option>
                  {inventory.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} (Current: {item.currentStock} {item.unit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Order Quantity</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={orderQty}
                    onChange={(e) => setOrderQty(Number(e.target.value))}
                    className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Preferred Supplier</label>
                  <select
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659]"
                  >
                    <option value="Central Farms Co.">Central Farms Co.</option>
                    <option value="Dairy Traders Ltd.">Dairy Traders Ltd.</option>
                    <option value="Zayka Spice Importers">Zayka Spice Importers</option>
                    <option value="Gourmet Provisions Inc.">Gourmet Provisions Inc.</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-[#E2B659] hover:bg-[#c99a3c] text-black font-semibold text-xs font-mono py-2.5 rounded-lg cursor-pointer transition-colors text-center"
                >
                  PLACE PURCHASE ORDER
                </button>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 bg-[#131B2E] hover:bg-[#1c2742] border border-[#202E45] text-gray-400 hover:text-white font-mono text-xs rounded-lg cursor-pointer transition-colors"
                >
                  CANCEL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RENDER VIEW 1: Dashboard metrics */}
      {activeTab === 'Dashboard' ? (
        <div className="space-y-8 animate-fade-in">
          {/* KPI Mini charts row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-5 rounded-xl shadow-md">
              <span className="text-[10px] font-mono text-gray-500 uppercase tracking-wider block">Est. Asset Value</span>
              <h3 className="text-2xl font-bold font-sans text-white mt-2">₹1,42,850</h3>
              <p className="text-[10px] font-mono text-emerald-400 mt-1">Fully capitalized warehouse value</p>
            </div>
            <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-5 rounded-xl shadow-md">
              <span className="text-[10px] font-mono text-gray-500 uppercase tracking-wider block">Outstanding POs</span>
              <h3 className="text-2xl font-bold font-sans text-white mt-2">4 orders</h3>
              <p className="text-[10px] font-mono text-[#E2B659] mt-1">Next scheduled arrival: Tomorrow</p>
            </div>
            <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-5 rounded-xl shadow-md">
              <span className="text-[10px] font-mono text-red-400 uppercase tracking-wider block">Replenishment urgencies</span>
              <h3 className="text-2xl font-bold font-sans text-white mt-2">{criticalItems.length + lowStockItems.length} items</h3>
              <p className="text-[10px] font-mono text-red-500 mt-1 uppercase font-bold">Depletion risk imminent</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Stock Trend chart (Col-span 7) */}
            <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-7 flex flex-col justify-between min-h-[340px]">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight mb-2">Usage & Waste Trend (Past 30 Days)</h4>
                <p className="text-xs text-gray-400 mb-6">Stock burn speed vs. surplus kitchen waste rates</p>
                
                {/* Visual Area graph using CSS vectors */}
                <div className="relative h-44 border-b border-[#202E45]/60 pb-3 flex items-end">
                  <svg className="w-full h-full absolute inset-0 z-0">
                    {/* Fill */}
                    <path 
                      d="M0,150 L100,120 L200,140 L300,80 L400,60 L500,40 L600,90 M600,170 L500,170 L400,170 L300,170 L200,170 L100,170 L0,170 Z" 
                      fill="url(#grad)" 
                      className="opacity-15"
                    />
                    {/* Line */}
                    <path 
                      d="M0,150 L100,120 L200,140 L300,80 L400,60 L500,40 L600,90" 
                      fill="none" 
                      stroke="#E2B659" 
                      strokeWidth="2.5"
                    />
                    <defs>
                      <linearGradient id="grad" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#E2B659" />
                        <stop offset="100%" stopColor="transparent" />
                      </linearGradient>
                    </defs>
                  </svg>
                  
                  <div className="absolute inset-x-0 bottom-1 flex justify-between px-2 text-[9px] font-mono text-gray-500">
                    <span>Week 1</span>
                    <span>Week 2</span>
                    <span>Week 3</span>
                    <span>Week 4</span>
                  </div>
                </div>
              </div>
              <div className="pt-2"></div>
            </div>

            {/* Category Distribution (Col-span 5) */}
            <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-5 flex flex-col justify-between min-h-[340px]">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight mb-2">Category Distribution</h4>
                <p className="text-xs text-gray-400 mb-6">Warehouse volume distribution by category</p>

                <div className="space-y-4.5 font-mono text-xs">
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-gray-400">Dry Goods:</span>
                      <span className="text-white">45%</span>
                    </div>
                    <div className="w-full bg-[#1A253D] h-2 rounded-full overflow-hidden">
                      <div className="bg-[#E2B659] h-full w-[45%]"></div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-gray-400">Fresh Produce:</span>
                      <span className="text-white">30%</span>
                    </div>
                    <div className="w-full bg-[#1A253D] h-2 rounded-full overflow-hidden">
                      <div className="bg-sky-400 h-full w-[30%]"></div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-gray-400">Dairy:</span>
                      <span className="text-white">15%</span>
                    </div>
                    <div className="w-full bg-[#1A253D] h-2 rounded-full overflow-hidden">
                      <div className="bg-purple-400 h-full w-[15%]"></div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-gray-400">Spices & Oils:</span>
                      <span className="text-white">10%</span>
                    </div>
                    <div className="w-full bg-[#1A253D] h-2 rounded-full overflow-hidden">
                      <div className="bg-amber-600 h-full w-[10%]"></div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="pt-2"></div>
            </div>
          </div>
        </div>
      ) : (
        /* RENDER VIEW 2: Stock List (Screen 10 Style) */
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 rounded-xl overflow-hidden shadow-md space-y-0">
          <div className="p-5 border-b border-[#202E45]/40 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div className="relative w-80">
              <span className="absolute left-3 top-2.5 text-gray-500">
                <Search size={14} />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search stock catalog..."
                className="w-full bg-[#111827]/80 border border-[#202E45] rounded-lg py-1.5 pl-9 pr-3 text-xs text-white focus:outline-none focus:border-[#E2B659]"
              />
            </div>

            <div className="flex gap-1.5 bg-[#131B2E] p-1 rounded-lg border border-[#202E45]/30">
              {(['All', 'Dry Goods', 'Fresh Produce', 'Dairy', 'Spices & Oils'] as const).map((opt) => (
                <button
                  key={opt}
                  onClick={() => setCategoryFilter(opt)}
                  className={`text-[10px] font-mono font-bold px-2.5 py-1.5 rounded cursor-pointer transition-colors ${
                    categoryFilter === opt
                      ? 'bg-[#E2B659] text-[#0B0F19]'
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
                <tr className="border-b border-[#202E45]/40 bg-[#1A253D]/30 font-mono text-[10px] font-bold text-gray-400 uppercase">
                  <th className="p-4 pl-6">SKU / Item Name</th>
                  <th className="p-4">Category</th>
                  <th className="p-4 text-center">In Stock</th>
                  <th className="p-4 text-center">Safety Level</th>
                  <th className="p-4 text-right">Unit Price</th>
                  <th className="p-4 text-center">Status</th>
                  <th className="p-4 pr-6 text-right">Replenishment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#202E45]/30 text-xs text-gray-300 font-sans">
                {filteredStock.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-gray-500">
                      No stock matches found in the warehouse catalog.
                    </td>
                  </tr>
                ) : (
                  filteredStock.map((item) => (
                    <tr key={item.id} className="hover:bg-[#111827]/20 transition-colors">
                      <td className="p-4 pl-6">
                        <div className="font-semibold text-white">{item.name}</div>
                        <span className="text-[9px] font-mono text-gray-500 block">{item.id}</span>
                      </td>
                      <td className="p-4 font-mono font-medium text-gray-400">
                        {item.category}
                      </td>
                      <td className="p-4 text-center font-mono font-bold text-white">
                        {item.currentStock} {item.unit}
                      </td>
                      <td className="p-4 text-center font-mono text-gray-400">
                        {item.minStock} {item.unit}
                      </td>
                      <td className="p-4 text-right font-mono text-white">
                        ₹{item.pricePerUnit} / {item.unit}
                      </td>
                      <td className="p-4 text-center">
                        <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded border uppercase ${getStatusColor(item.status)}`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="p-4 pr-6 text-right">
                        {(item.status === 'Critical' || item.status === 'Low Stock' || item.status === 'Out of Stock') ? (
                          <button
                            onClick={() => {
                              setSelectedItemId(item.id);
                              setOrderQty(Math.max(item.minStock * 2 - item.currentStock, 20));
                              setIsFormOpen(true);
                            }}
                            className="px-2.5 py-1 bg-[#E2B659] hover:bg-[#c99a3c] text-black font-bold text-[10px] font-mono rounded cursor-pointer transition-colors flex items-center gap-1.5 ml-auto shadow"
                          >
                            <RefreshCw size={10} className="animate-spin-slow" />
                            <span>RESTOCK</span>
                          </button>
                        ) : (
                          <span className="text-[10px] font-mono text-[#E2B659] font-medium flex items-center justify-end gap-1 select-none pr-1">
                            <ShieldCheck size={12} className="text-emerald-500" /> SECURE
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
