import React, { useEffect, useRef, useState } from 'react';
import { ShoppingBag, Search, Plus, Minus, FileText, ChevronRight, Check, Edit3 } from 'lucide-react';
import { MenuItem, OrderItem } from '../types';
import { forgetPendingTicket, pendingTicketId, rememberPendingTicket } from '../lib/pendingTicket';

interface NewOrderScreenProps {
  prefill?: { customerName: string; tableNo: string; reservationId?: string; walkinVisitId?: string; tableId?: string } | null;
  menuItems: MenuItem[];
  tableReferences: readonly string[];
  ticketScope: string;
  onAddOrder: (id: string, customerName: string, tableNo: string, items: OrderItem[], specialInstructions: string,
    visit?: { reservationId?: string; walkinVisitId?: string; tableId: string }) =>
    Promise<'saved' | 'previous-ticket'>;
  onConfirmOrder: (id: string, signal: AbortSignal) => Promise<boolean>;
  onNavigate: (tab: string) => void;
  onAddMenuItem?: (item: Omit<MenuItem, 'id'>) => void;
  onUpdateMenuItem?: (item: MenuItem) => void;
}

export default function NewOrderScreen({
  prefill,
  menuItems,
  tableReferences,
  ticketScope,
  onAddOrder,
  onConfirmOrder,
  onNavigate,
  onAddMenuItem,
  onUpdateMenuItem
}: NewOrderScreenProps) {
  const [activeCategory, setActiveCategory] = useState<'All' | 'Appetizers' | 'Mains' | 'Desserts' | 'Beverages'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  
  // POS Order form states
  const [customerName, setCustomerName] = useState(prefill?.customerName ?? '');
  const [tableNo, setTableNo] = useState(prefill?.tableNo ?? '');
  const linkedVisit = Boolean(prefill?.reservationId || prefill?.walkinVisitId);
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [ticketItems, setTicketItems] = useState<{ item: MenuItem; qty: number; customPrice?: number }[]>([]);
  const [success, setSuccess] = useState<'saved' | 'previous-ticket' | null>(null);
  const [recovering, setRecovering] = useState(() => Boolean(pendingTicketId(ticketScope)));
  const [checkingPending, setCheckingPending] = useState(recovering);
  const [recovered, setRecovered] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const inFlight = useRef(false);
  const pendingTicket = useRef<Parameters<NewOrderScreenProps['onAddOrder']> | null>(null);
  const canSubmitTable = submitError || tableReferences.includes(tableNo);

  useEffect(() => {
    const id = pendingTicketId(ticketScope);
    if (!id) return;
    const controller = new AbortController();
    void onConfirmOrder(id, controller.signal).then(found => {
      if (!found || controller.signal.aborted) return;
      forgetPendingTicket(ticketScope, id);
      setRecovering(false);
      setRecovered(true);
    }).catch(() => {
      // Retain the ID when connectivity prevents confirming the earlier ticket.
    }).finally(() => {
      if (!controller.signal.aborted) setCheckingPending(false);
    });
    return () => controller.abort();
  }, [onConfirmOrder, ticketScope]);

  // Custom Dish Creation Form States
  const [showAddDishModal, setShowAddDishModal] = useState(false);
  const [newDishName, setNewDishName] = useState('');
  const [newDishPrice, setNewDishPrice] = useState('');
  const [newDishCategory, setNewDishCategory] = useState<'Appetizers' | 'Mains' | 'Desserts' | 'Beverages'>('Mains');
  const [newDishPrepTime, setNewDishPrepTime] = useState('15');
  const [newDishDesc, setNewDishDesc] = useState('');

  // Catalog Dish Customization States
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [editDishName, setEditDishName] = useState('');
  const [editDishPrice, setEditDishPrice] = useState('');
  const [editDishCategory, setEditDishCategory] = useState<'Appetizers' | 'Mains' | 'Desserts' | 'Beverages'>('Mains');
  const [editDishPrepTime, setEditDishPrepTime] = useState('15');
  const [editDishDesc, setEditDishDesc] = useState('');

  // Ticket Item Inline Custom Price States
  const [editingTicketPriceId, setEditingTicketPriceId] = useState<string | null>(null);
  const [tempTicketPrice, setTempTicketPrice] = useState('');

  const filteredItems = menuItems.filter(item => {
    const matchesCategory = activeCategory === 'All' || item.category === activeCategory;
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch && item.isAvailable;
  });

  const handleAddItem = (item: MenuItem) => {
    if (pendingTicket.current) return;
    setTicketItems(prev => {
      const existing = prev.find(i => i.item.id === item.id);
      if (existing) {
        return prev.map(i => i.item.id === item.id ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { item, qty: 1 }];
    });
  };

  const handleRemoveItem = (itemId: string) => {
    setTicketItems(prev => {
      const existing = prev.find(i => i.item.id === itemId);
      if (existing && existing.qty > 1) {
        return prev.map(i => i.item.id === itemId ? { ...i, qty: i.qty - 1 } : i);
      }
      return prev.filter(i => i.item.id !== itemId);
    });
  };

  const handleClear = () => {
    setTicketItems([]);
    setCustomerName(linkedVisit ? prefill?.customerName ?? '' : '');
    setTableNo(linkedVisit ? prefill?.tableNo ?? '' : '');
    setSpecialInstructions('');
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkingPending || inFlight.current || !canSubmitTable || ticketItems.length === 0 || !customerName.trim()) return;

    const itemsPayload: OrderItem[] = ticketItems.map(ti => ({
      menuItemId: ti.item.id,
      name: ti.item.name,
      price: ti.customPrice ?? ti.item.price,
      quantity: ti.qty
    }));

    const id = pendingTicket.current?.[0] ?? pendingTicketId(ticketScope) ?? `ORD-${crypto.randomUUID()}`;
    pendingTicket.current ??= [id, customerName.trim(), tableNo, itemsPayload, specialInstructions,
      linkedVisit && prefill?.tableId
        ? { reservationId: prefill.reservationId, walkinVisitId: prefill.walkinVisitId, tableId: prefill.tableId } : undefined];
    rememberPendingTicket(ticketScope, id);
    inFlight.current = true;
    setSubmitting(true);
    setSubmitError(false);
    try {
      const result = await onAddOrder(...pendingTicket.current);
      forgetPendingTicket(ticketScope, id);
      pendingTicket.current = null;
      setRecovering(false);
      if (result === 'saved') handleClear();
      setSuccess(result);
    } catch {
      setSubmitError(true);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  const total = ticketItems.reduce((sum, ti) => sum + ((ti.customPrice ?? ti.item.price) * ti.qty), 0);

  const handleCreateDish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDishName.trim() || !newDishPrice) return;
    
    // Fallback high-quality food image based on category
    const fallbacks = {
      Appetizers: 'https://images.unsplash.com/photo-1541532713592-79a0317b6b77?auto=format&fit=crop&q=80&w=600',
      Mains: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&q=80&w=600',
      Desserts: 'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&q=80&w=600',
      Beverages: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&q=80&w=600'
    };

    if (onAddMenuItem) {
      onAddMenuItem({
        name: newDishName,
        price: parseFloat(newDishPrice),
        category: newDishCategory,
        prepTime: parseInt(newDishPrepTime) || 15,
        description: newDishDesc || `${newDishName} - Prepared fresh by the kitchen.`,
        isAvailable: true,
        image: fallbacks[newDishCategory]
      });
    }

    // Reset states & close
    setNewDishName('');
    setNewDishPrice('');
    setNewDishPrepTime('15');
    setNewDishDesc('');
    setShowAddDishModal(false);
  };

  const handleOpenEditModal = (item: MenuItem, e: React.MouseEvent) => {
    e.stopPropagation(); // Avoid adding to order ticket when clicking edit!
    setEditingDish(item);
    setEditDishName(item.name);
    setEditDishPrice(String(item.price));
    setEditDishCategory(item.category);
    setEditDishPrepTime(String(item.prepTime));
    setEditDishDesc(item.description || '');
  };

  const handleSaveDishEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDish || !editDishName.trim() || !editDishPrice) return;

    if (onUpdateMenuItem) {
      onUpdateMenuItem({
        ...editingDish,
        name: editDishName,
        price: parseFloat(editDishPrice),
        category: editDishCategory,
        prepTime: parseInt(editDishPrepTime) || 15,
        description: editDishDesc
      });
    }

    setEditingDish(null);
  };

  return (
    <div id="new_order_screen" className="h-[calc(100vh-80px)] flex flex-col md:flex-row animate-fade-in select-none selection:bg-[#E6B94F] selection:text-black">
      {/* Left Panel: Food Grid (POS catalog) */}
      <div id="pos_catalog_panel" className="flex-1 flex flex-col h-full bg-[#0A211B] border-r border-[#285044]/40 overflow-hidden">
        <div className="p-6 border-b border-[#285044]/40 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shrink-0">
          <div>
            <h3 className="font-sans font-bold text-white text-base tracking-tight">POS Terminal</h3>
            <p className="text-xs text-gray-400 mt-1">Tap menu items to add them to the ticket.</p>
            {checkingPending && <p role="status" className="text-xs text-amber-300">Checking the previous ticket…</p>}
            {recovered && <p role="status" className="text-xs text-green-300">The previous ticket was saved.</p>}
            {recovering && !checkingPending && <p role="status" className="text-xs text-amber-300">
              The previous ticket could not be confirmed. Check Orders or retry the same ticket.
            </p>}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
            {/* Create Custom Dish Button */}
            {onAddMenuItem && <button
              type="button"
              onClick={() => setShowAddDishModal(true)}
              className="bg-[#E6B94F]/10 hover:bg-[#E6B94F] text-[#E6B94F] hover:text-black border border-[#E6B94F]/20 hover:border-[#E6B94F] px-3 py-1.5 rounded-lg text-xs font-sans font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all shrink-0"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>+ NEW CUSTOM DISH</span>
            </button>}

            <div className="relative w-full sm:w-64">
              <span className="absolute left-3 top-2.5 text-gray-500">
                <Search size={14} />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search POS catalog..."
                className="w-full bg-[#102A24]/80 border border-[#285044] rounded-lg py-1.5 pl-9 pr-3 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
              />
            </div>
          </div>
        </div>

        {/* Tab categories */}
        <div className="px-6 py-3 border-b border-[#285044]/30 bg-[#0A211B]/50 flex gap-1.5 overflow-x-auto shrink-0 custom-scrollbar">
          {(['All', 'Appetizers', 'Mains', 'Desserts', 'Beverages'] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1 text-[10px] font-mono font-bold border rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeCategory === cat
                  ? 'bg-[#E6B94F] text-black border-[#E6B94F]'
                  : 'bg-[#153329]/60 text-gray-400 border-[#285044] hover:text-white'
              }`}
            >
              {cat.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Catalog items grid scrollable */}
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className="p-4 bg-[#123127]/60 border border-[#285044]/40 hover:border-[#E6B94F]/40 rounded-xl flex items-center justify-between gap-3 transition-all group"
            >
              {/* Click to add main area */}
              <div
                onClick={() => handleAddItem(item)}
                className="flex-1 min-w-0 cursor-pointer"
                title="Click to add to kitchen ticket"
              >
                <h4 className="font-sans font-semibold text-white text-xs truncate group-hover:text-[#E6B94F] transition-colors">
                  {item.name}
                </h4>
                <div className="flex items-center gap-2 mt-1.5">
                  <span className="text-[10px] font-mono font-bold text-[#E6B94F]">₹{item.price}</span>
                  <span className="text-[8px] font-mono text-gray-500 bg-[#102A24] px-1 py-0.5 rounded">
                    {item.prepTime || 15}m prep
                  </span>
                </div>
              </div>

              {/* Action buttons (Edit & Add) */}
              <div className="flex items-center gap-1.5 shrink-0">
                {onUpdateMenuItem && <button
                  type="button"
                  onClick={(e) => handleOpenEditModal(item, e)}
                  title="Customize Dish & Price"
                  className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#1B4035] border border-transparent hover:border-[#285044]/40 transition-colors cursor-pointer"
                >
                  <Edit3 size={11} />
                </button>}

                <button
                  type="button"
                  onClick={() => handleAddItem(item)}
                  title="Add to Ticket"
                  className="p-1.5 bg-[#E6B94F]/10 hover:bg-[#E6B94F] rounded-lg text-[#E6B94F] hover:text-black border border-[#E6B94F]/20 transition-colors cursor-pointer"
                >
                  <Plus size={11} strokeWidth={2.5} />
                </button>

                <div className="w-10 h-10 rounded-md bg-[#102A24] overflow-hidden shrink-0 border border-[#285044]/30 ml-0.5">
                  <img src={item.image} alt={item.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right Panel: Ticket Checkout Builder */}
      <div id="pos_ticket_builder" className="w-full md:w-[320px] lg:w-[380px] flex flex-col justify-between shrink-0 h-full bg-[#071612]/80 p-6 overflow-y-auto custom-scrollbar">
        {success ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center animate-fade-in">
            <span className="w-14 h-14 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-4 animate-bounce">
              <Check size={28} strokeWidth={3} />
            </span>
            <h4 className="font-sans font-bold text-white text-base">
              {success === 'saved' ? 'Ticket submitted' : 'Previous ticket found'}
            </h4>
            <p className="text-xs text-gray-400 mt-1">
              {success === 'saved' ? 'The ticket is saved and available to the kitchen.'
                : 'Your earlier ticket is already saved. This draft is still open.'}
            </p>
            <button type="button" onClick={() => onNavigate('orders')}
              className="mt-4 rounded border border-[#285044] px-3 py-2 text-sm text-white">View orders</button>
            <button type="button" onClick={() => setSuccess(null)}
              className="mt-2 rounded border border-[#285044] px-3 py-2 text-sm text-white">
              {success === 'saved' ? 'Start another ticket' : 'Return to current draft'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitOrder} className="flex flex-col justify-between h-full space-y-5">
            <fieldset disabled={submitting || submitError} className="min-w-0 space-y-4 flex-1 flex flex-col overflow-hidden">
              <div className="flex justify-between items-center shrink-0 border-b border-[#285044]/40 pb-3">
                <h4 className="font-sans font-bold text-white text-sm tracking-tight flex items-center gap-1.5">
                  <ShoppingBag size={16} className="text-[#E6B94F]" /> Kitchen Ticket Builder
                </h4>
                {ticketItems.length > 0 && (
                  <button 
                    type="button" 
                    onClick={handleClear}
                    className="text-[10px] font-mono text-red-400 hover:underline cursor-pointer"
                  >
                    CLEAR ALL
                  </button>
                )}
              </div>

              {/* Floor Details Form */}
              <div className="grid grid-cols-2 gap-4 shrink-0">
                <div>
                  <label htmlFor="pos-customer" className="block text-[9px] font-mono text-gray-500 uppercase tracking-wider mb-1">Customer Name</label>
                  <input
                    id="pos-customer"
                    readOnly={linkedVisit}
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
                <div>
                  <label htmlFor="pos-table" className="block text-[9px] font-mono text-gray-500 uppercase tracking-wider mb-1">Assign Table</label>
                  <select
                    id="pos-table"
                    disabled={linkedVisit || submitting || submitError}
                    value={tableReferences.includes(tableNo) ? tableNo : ''}
                    onChange={(e) => setTableNo(e.target.value)}
                    className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  >
                    <option value="" disabled>{tableReferences.length ? 'Select a table' : 'No tables available'}</option>
                    {tableReferences.map((tbl) => (
                      <option key={tbl} value={tbl}>{tbl}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Selected Items Scrollable list */}
              <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 divide-y divide-[#285044]/30">
                {ticketItems.length === 0 ? (
                  <div className="text-center text-gray-500 py-20 text-xs font-sans">
                    Ticket is blank. Tap items on the left to start building.
                  </div>
                ) : (
                  ticketItems.map((ti) => {
                    const isEditingThisPrice = editingTicketPriceId === ti.item.id;
                    const displayPrice = ti.customPrice ?? ti.item.price;

                    return (
                      <div key={ti.item.id} className="py-3 flex justify-between items-center text-xs">
                        <div className="flex-1 min-w-0 pr-2">
                          <h5 className="font-sans font-bold text-white truncate">{ti.item.name}</h5>
                          {isEditingThisPrice ? (
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="text-[10px] font-mono text-[#E6B94F]">₹</span>
                              <input
                                type="number"
                                value={tempTicketPrice}
                                onChange={(e) => setTempTicketPrice(e.target.value)}
                                className="w-20 bg-[#102A24] border border-[#E6B94F] rounded px-1.5 py-0.5 text-[10px] font-mono text-white focus:outline-none"
                                autoFocus
                                onBlur={() => {
                                  const val = parseFloat(tempTicketPrice);
                                  if (!isNaN(val) && val >= 0) {
                                    setTicketItems(prev => prev.map(i => i.item.id === ti.item.id ? { ...i, customPrice: val } : i));
                                  }
                                  setEditingTicketPriceId(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    const val = parseFloat(tempTicketPrice);
                                    if (!isNaN(val) && val >= 0) {
                                      setTicketItems(prev => prev.map(i => i.item.id === ti.item.id ? { ...i, customPrice: val } : i));
                                    }
                                    setEditingTicketPriceId(null);
                                  }
                                }}
                              />
                            </div>
                          ) : onUpdateMenuItem ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTicketPriceId(ti.item.id);
                                setTempTicketPrice(String(displayPrice));
                              }}
                              className="text-[10px] font-mono text-[#E6B94F] hover:underline mt-0.5 flex items-center gap-1 cursor-pointer group"
                              title="Click to customize price for this ticket"
                            >
                              <span>₹{displayPrice} each</span>
                              <Edit3 size={8} className="opacity-0 group-hover:opacity-100 transition-opacity text-gray-500" />
                            </button>
                          ) : <span className="text-[10px] font-mono text-[#E6B94F]">₹{displayPrice} each</span>}
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(ti.item.id)}
                            className="p-1 bg-[#1B4035] hover:bg-[#285044] rounded text-gray-400 hover:text-white cursor-pointer"
                          >
                            <Minus size={10} strokeWidth={2.5} />
                          </button>
                          <span className="font-mono font-bold text-white w-4 text-center">{ti.qty}</span>
                          <button
                            type="button"
                            onClick={() => handleAddItem(ti.item)}
                            className="p-1 bg-[#1B4035] hover:bg-[#285044] rounded text-gray-400 hover:text-white cursor-pointer"
                          >
                            <Plus size={10} strokeWidth={2.5} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Chef special notes */}
              {ticketItems.length > 0 && (
                <div className="shrink-0">
                  <label className="block text-[9px] font-mono text-gray-500 uppercase tracking-wider mb-1">Chef Instructions</label>
                  <textarea
                    value={specialInstructions}
                    onChange={(e) => setSpecialInstructions(e.target.value)}
                    placeholder="e.g. Biryani extra spicy, serve starters first..."
                    className="w-full h-14 bg-[#102A24] border border-[#285044] rounded-lg px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-[#E6B94F] resize-none"
                  />
                </div>
              )}
            </fieldset>

            {/* Price Calculations & Submission block */}
            <div className="shrink-0 border-t border-[#285044]/40 pt-4 space-y-4">
              <div className="space-y-1.5 text-xs font-mono">
                <div className="flex justify-between font-sans text-sm font-bold text-white pt-1">
                  <span>Ticket total:</span>
                  <span className="font-mono text-base text-[#E6B94F]">₹{total.toFixed(2)}</span>
                </div>
              </div>

              {submitError && <p role="alert" className="text-xs text-amber-300">
                The ticket could not be confirmed. Retry the same ticket, or check Orders before starting another.
              </p>}
              <button
                type="submit"
                disabled={checkingPending || submitting || !canSubmitTable || ticketItems.length === 0 || !customerName.trim()}
                className="w-full bg-[#E6B94F] hover:bg-[#C99B35] disabled:bg-gray-700 disabled:text-gray-500 text-black font-semibold text-xs font-mono py-3 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-lg"
              >
                <span>{submitting ? 'SAVING TICKET…' : submitError ? 'RETRY TICKET' : 'SUBMIT TICKET TO KITCHEN'}</span>
                <ChevronRight size={14} strokeWidth={2.5} />
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Create Custom Dish Modal */}
      {showAddDishModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 animate-fade-in">
          <div className="bg-[#123127] border border-[#285044] p-6 rounded-xl w-full max-w-md text-white shadow-2xl relative">
            <h4 className="font-sans font-bold text-lg text-white mb-1">Create Custom Dish</h4>
            <p className="text-xs text-gray-400 mb-4">Add a new customized dish to your restaurant menu catalog.</p>
            
            <form onSubmit={handleCreateDish} className="space-y-4">
              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Dish Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Garlic Butter Lobster"
                  value={newDishName}
                  onChange={(e) => setNewDishName(e.target.value)}
                  className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Price (₹)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="450"
                    value={newDishPrice}
                    onChange={(e) => setNewDishPrice(e.target.value)}
                    className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Prep Time (mins)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="15"
                    value={newDishPrepTime}
                    onChange={(e) => setNewDishPrepTime(e.target.value)}
                    className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Category</label>
                <select
                  value={newDishCategory}
                  onChange={(e) => setNewDishCategory(e.target.value as any)}
                  className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                >
                  <option value="Appetizers">Appetizers</option>
                  <option value="Mains">Mains</option>
                  <option value="Desserts">Desserts</option>
                  <option value="Beverages">Beverages</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Description</label>
                <textarea
                  placeholder="Describe the main ingredients and sensory notes..."
                  value={newDishDesc}
                  onChange={(e) => setNewDishDesc(e.target.value)}
                  className="w-full h-16 bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] resize-none"
                />
              </div>

              <div className="flex gap-3 justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddDishModal(false)}
                  className="px-4 py-2 border border-[#285044] hover:bg-[#1B4035] rounded-lg text-xs font-semibold text-gray-300 hover:text-white cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E6B94F] hover:bg-[#C99B35] text-black rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                >
                  Add to Catalog
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit/Customize Catalog Dish Modal */}
      {editingDish && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 animate-fade-in">
          <div className="bg-[#123127] border border-[#285044] p-6 rounded-xl w-full max-w-md text-white shadow-2xl relative">
            <h4 className="font-sans font-bold text-lg text-white mb-1">Customize Dish</h4>
            <p className="text-xs text-gray-400 mb-4">Edit pricing and information globally for this menu item.</p>
            
            <form onSubmit={handleSaveDishEdit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Dish Name</label>
                <input
                  type="text"
                  required
                  value={editDishName}
                  onChange={(e) => setEditDishName(e.target.value)}
                  className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Price (₹)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={editDishPrice}
                    onChange={(e) => setEditDishPrice(e.target.value)}
                    className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Prep Time (mins)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={editDishPrepTime}
                    onChange={(e) => setEditDishPrepTime(e.target.value)}
                    className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Category</label>
                <select
                  value={editDishCategory}
                  onChange={(e) => setEditDishCategory(e.target.value as any)}
                  className="w-full bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F]"
                >
                  <option value="Appetizers">Appetizers</option>
                  <option value="Mains">Mains</option>
                  <option value="Desserts">Desserts</option>
                  <option value="Beverages">Beverages</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Description</label>
                <textarea
                  value={editDishDesc}
                  onChange={(e) => setEditDishDesc(e.target.value)}
                  className="w-full h-16 bg-[#102A24] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] resize-none"
                />
              </div>

              <div className="flex gap-3 justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setEditingDish(null)}
                  className="px-4 py-2 border border-[#285044] hover:bg-[#1B4035] rounded-lg text-xs font-semibold text-gray-300 hover:text-white cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E6B94F] hover:bg-[#C99B35] text-black rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
