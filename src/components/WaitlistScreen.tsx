import AnonymousArrival, { type AnonymousVisit } from './AnonymousArrival';
import React, { useState } from 'react';
import { UtensilsCrossed, Plus, Clock, MessageSquare, Check, Bell, AlertTriangle, HelpCircle, MapPin, Sparkles } from 'lucide-react';
import { WaitlistItem, Order } from '../types';
interface RestaurantTable {
  id: string
  tableReference: string
  capacity: number
  status: 'Occupied' | 'Vacant'
  currentGuest: string
  section: string
}
interface WaitlistScreenProps {
  anonymousArrival?: { restaurantId: string; actorId: string; onReady: (visit: AnonymousVisit) => void };
  waitlist: WaitlistItem[];
  onAddWaitlist: (item: Omit<WaitlistItem, 'id'>) => void;
  onUpdateWaitlistStatus: (id: string, status: WaitlistItem['status']) => void;
  onSeatParty: (waitlistId: string, tableId: string) => Promise<void>;
  onStartTableOrder: (tableId: string) => void;
  onManageWalkin: (tableId: string, action: 'move' | 'completed' | 'cancelled', target?: string) => Promise<void>;
  orders: Order[];
  tables: RestaurantTable[]

}

export default function WaitlistScreen({
  waitlist,
  onAddWaitlist,
  onUpdateWaitlistStatus,
  onSeatParty,
  onStartTableOrder,
  onManageWalkin,
  anonymousArrival,
  orders,
  tables
}: WaitlistScreenProps) {

  const [selectedWaitlistId, setSelectedWaitlistId] = useState<string>('');
  const [manageTable, setManageTable] = useState('');
  const [moveTarget, setMoveTarget] = useState('');
  const [managingVisit, setManagingVisit] = useState(false);
  const manageVisit = async (action: 'move' | 'completed' | 'cancelled') => {
    if (!manageTable || managingVisit || (action === 'move' && !moveTarget)) return;
    setManagingVisit(true);
    try {
      await onManageWalkin(manageTable, action, action === 'move' ? moveTarget : undefined);
      setManageTable('');
      setMoveTarget('');
    } finally { setManagingVisit(false); }
  };

  // Waitlist form popup
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [size, setSize] = useState(2);
  const [notes, setNotes] = useState('');
  const [phone, setPhone] = useState('');

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !phone) return;
    const est = waitlist.length * 10 + 5;
    onAddWaitlist({
      name,
      size: Number(size),
      timeAdded: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      estWaitTime: est,
      status: 'Waiting',
      notes,
      phone
    });
    setName('');
    setNotes('');
    setPhone('');
    setIsFormOpen(false);
  };

  const handleSeatPartyToTable = async (tableId: string) => {
  if (!selectedWaitlistId) {
    alert('Please select a party from the waitlist first!');
    return;
  }

  const party = waitlist.find(
    w => w.id === selectedWaitlistId
  );

  if (!party) return;

  const table = tables.find(t => t.id === tableId);

  if (!table || table.status !== 'Vacant') {
    alert('This table is not vacant.');
    return;
  }

  try {
    await onSeatParty(selectedWaitlistId, tableId);

    setSelectedWaitlistId('');
  } catch (error) {
    alert(error instanceof Error ? error.message : 'Failed to seat party. Please try again.');
  }
};

  return (
    <div id="waitlist_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E6B94F] selection:text-black">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E6B94F]/10 border border-[#E6B94F]/20 text-[#E6B94F] rounded-lg">
              <UtensilsCrossed size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E6B94F] uppercase tracking-wider">Hostess Deck</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Waitlist & Table Allocations
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Track walk-ins, record manual contact, and seat parties visually on the interactive digital floor grid.
          </p>
        </div>

        <button 
          onClick={() => setIsFormOpen(true)}
          className="px-4 py-2 bg-[#E6B94F] hover:bg-[#C99B35] text-black text-xs font-mono font-bold rounded-lg flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Plus size={14} strokeWidth={3} />
          <span>ADD WALK-IN PARTY</span>
        </button>
      </div>

      {anonymousArrival && <AnonymousArrival key={anonymousArrival.restaurantId + anonymousArrival.actorId}
        {...anonymousArrival} tables={tables} />}

      {/* Waitlist Form Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-[#061A16]/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#0D2821] border border-[#285044] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h3 className="font-sans font-bold text-white text-base tracking-tight flex items-center gap-2 border-b border-[#285044]/60 pb-3">
              <UtensilsCrossed size={16} className="text-[#E6B94F]" /> Add Waitlist Walk-In
            </h3>

            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Customer Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Liam Thompson"
                  className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Contact Phone</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. +91 91234 56789"
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Party Size</label>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    required
                    value={size}
                    onChange={(e) => setSize(Number(e.target.value))}
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Seating Preferences / Notes</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Patio requested, high chair needed..."
                  className="w-full h-20 bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors resize-none"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-[#E6B94F] hover:bg-[#C99B35] text-black font-semibold text-xs font-mono py-2.5 rounded-lg cursor-pointer transition-colors text-center"
                >
                  ADD Walk-In
                </button>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 bg-[#123127] hover:bg-[#1F4639] border border-[#285044] text-gray-400 hover:text-white font-mono text-xs rounded-lg cursor-pointer transition-colors"
                >
                  CANCEL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Main Waitlist & Floor View Splits */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Walk-in Waitlist Queue (Col-span 5) */}
        <div className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-5 flex flex-col justify-between min-h-[460px]">
          <div>
            <div className="flex justify-between items-start mb-5">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Walk-In Waitlist</h4>
                <p className="text-xs text-gray-400 mt-1">Select a party below, then click a Vacant table on the right to seat them.</p>
              </div>
            </div>

            <div className="space-y-3.5 max-h-[360px] overflow-y-auto custom-scrollbar pr-1">
              {waitlist.filter(w => w.status !== 'Seated' && w.status !== 'Cancelled').length === 0 ? (
                <div className="text-center text-gray-500 py-16 text-xs font-sans">
                  Waitlist queue is empty. Use "Add Walk-In" to log a party.
                </div>
              ) : (
                waitlist
                  .filter(w => w.status !== 'Seated' && w.status !== 'Cancelled')
                  .map((item) => {
                    const isSelected = selectedWaitlistId === item.id;
                    return (
                      <div 
                        key={item.id}
                        onClick={() => setSelectedWaitlistId(isSelected ? '' : item.id)}
                        className={`p-4 rounded-xl border transition-all cursor-pointer block relative ${
                          isSelected 
                            ? 'bg-[#16382E] border-[#E6B94F] ring-2 ring-[#E6B94F]/10' 
                            : 'bg-[#102A24]/45 border-[#285044]/60 hover:border-[#E6B94F]/30'
                        }`}
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <h5 className="text-xs font-sans font-bold text-white flex items-center gap-1.5">
                              {item.name}
                              <span className="text-[9px] font-mono font-medium text-gray-500 px-1 py-0.2 bg-[#1B4035] rounded">
                                P:{item.size}
                              </span>
                            </h5>
                            <p className="text-[10px] font-mono text-gray-400 mt-1 flex items-center gap-1">
                              <Clock size={10} /> Added {item.timeAdded} • Est. wait: <span className="text-[#E6B94F] font-bold">{item.estWaitTime} mins</span>
                            </p>
                            {item.notes && (
                              <p className="text-[10px] font-sans italic text-gray-500 mt-1.5 leading-tight">
                                Notes: {item.notes}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {item.status === 'Waiting' && (
                              <button
                                onClick={(e) => { e.stopPropagation(); onUpdateWaitlistStatus(item.id, 'Notified'); }}
                                className="px-2 py-1 bg-[#E6B94F]/10 hover:bg-[#E6B94F]/20 border border-[#E6B94F]/20 text-[#E6B94F] text-[9px] font-mono font-bold rounded cursor-pointer transition-colors"
                              >
                                MARK CONTACTED
                              </button>
                            )}
                            {item.status === 'Notified' && (
                              <span className="text-[9px] font-mono bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                                <Bell size={10} /> CONTACTED
                              </span>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <div className="mt-3 pt-3 border-t border-[#285044]/60 text-[9px] font-mono text-amber-500 font-bold animate-pulse">
                            * Selected. Now choose a VACANT table on the floor plan to assign.
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
            </div>
          </div>
          <div className="pt-2"></div>
        </div>

        {/* Interactive Floor View Mini-Map (Col-span 7) */}
        <div className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-7 flex flex-col justify-between min-h-[460px]">
          <div>
            <div className="flex justify-between items-start mb-6">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Interactive Digital Floor Plan</h4>
                <p className="text-xs text-gray-400 mt-1">Live grid mapping restaurant seating availability.</p>
              </div>
              <div className="flex gap-4 text-[10px] font-mono">
                <span className="flex items-center gap-1 text-gray-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#123127] border border-[#285044]"></span> Vacant
                </span>
                <span className="flex items-center gap-1 text-red-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500/10 border border-red-500/30"></span> Occupied
                </span>
              </div>
            </div>

            {/* 2D Grid Representation */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 p-4 border border-[#285044]/40 rounded-xl bg-[#081C17]/40 h-80 overflow-y-auto custom-scrollbar">
              {tables.map((tbl) => {
                const isVacant = tbl.status === 'Vacant';
                return (
                  <button
                    key={tbl.id}
                    type="button"
                    onClick={() => isVacant ? void handleSeatPartyToTable(tbl.id) : onStartTableOrder(tbl.id)}
                    className={`p-3.5 rounded-xl border flex flex-col justify-between items-start text-left h-24 transition-all relative ${
                      isVacant 
                        ? 'bg-[#123127]/50 border-[#285044]/60 hover:border-[#E6B94F] hover:bg-[#1B4035]/40 cursor-pointer' 
                        : 'bg-red-500/5 border-red-500/15 hover:border-[#E6B94F]/40 cursor-pointer'
                    }`}
                  >
                    <div className="w-full flex justify-between items-center">
                      <span className="font-mono text-xs font-bold text-white">{tbl.tableReference || 'Unnamed table'}</span>
                      <span className="text-[9px] font-mono font-medium text-gray-500 bg-[#1B4035] px-1 py-0.2 rounded">
                        Cap: {tbl.capacity}
                      </span>
                    </div>

                    <div className="mt-2.5">
                      {isVacant ? (
                        <span className="text-[10px] font-mono font-bold text-emerald-400">VACANT</span>
                      ) : (
                        <div>
                          <p className="text-[10px] font-sans font-bold text-gray-300 truncate max-w-[110px]">{tbl.currentGuest}</p>
                          <span className="text-[8px] font-mono text-red-400 font-bold uppercase tracking-widest mt-0.5 block">Seated</span>
                          <span className="text-[9px] text-[#E6B94F]">Start order</span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs pt-4">
            <label htmlFor="walkin-manage-table">Manage walk-in</label>
            <select id="walkin-manage-table" value={manageTable} disabled={managingVisit}
              onChange={event => { setManageTable(event.target.value); setMoveTarget(''); }}
              className="bg-[#102A24] border border-[#285044] rounded p-2">
              <option value="">Choose occupied table</option>
              {tables.filter(table => table.status === 'Occupied').map(table =>
                <option key={table.id} value={table.id}>{table.tableReference}</option>)}
            </select>
            {manageTable && <>
              <select aria-label="Move walk-in to" value={moveTarget} disabled={managingVisit}
                onChange={event => setMoveTarget(event.target.value)} className="bg-[#102A24] border border-[#285044] rounded p-2">
                <option value="">Choose vacant table</option>
                {tables.filter(table => table.status === 'Vacant').map(table =>
                  <option key={table.id} value={table.id}>{table.tableReference}</option>)}
              </select>
              <button type="button" disabled={!moveTarget || managingVisit} onClick={() => void manageVisit('move')}>Move visit</button>
              <button type="button" disabled={managingVisit} onClick={() => void manageVisit('completed')}>Complete walk-in</button>
              <button type="button" disabled={managingVisit} onClick={() => void manageVisit('cancelled')}>Cancel walk-in</button>
            </>}
          </div>

          <div className="text-[10px] font-mono text-gray-500 uppercase mt-4 pt-4 border-t border-[#285044]/30 flex justify-between">
            <span>* Double tap walk-in cards to eject from queue</span>
            <span>{tables.filter(table => table.status === 'Vacant').length} tables vacant</span>
          </div>
        </div>
      </div>
    </div>
  );
}
