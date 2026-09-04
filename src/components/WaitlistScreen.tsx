import React, { useState } from 'react';
import { UtensilsCrossed, Plus, Clock, MessageSquare, Check, Bell, AlertTriangle, HelpCircle, MapPin, Sparkles } from 'lucide-react';
import { WaitlistItem, Order } from '../types';

interface WaitlistScreenProps {
  waitlist: WaitlistItem[];
  onAddWaitlist: (item: Omit<WaitlistItem, 'id'>) => void;
  onUpdateWaitlistStatus: (id: string, status: WaitlistItem['status']) => void;
  onSeatParty: (waitlistId: string, tableNo: string) => void;
  orders: Order[];
}

export default function WaitlistScreen({
  waitlist,
  onAddWaitlist,
  onUpdateWaitlistStatus,
  onSeatParty,
  orders
}: WaitlistScreenProps) {
  const [selectedWaitlistId, setSelectedWaitlistId] = useState<string>('');
  const [smsNotification, setSmsNotification] = useState<string>('');
  
  // Waitlist form popup
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [size, setSize] = useState(2);
  const [notes, setNotes] = useState('');
  const [phone, setPhone] = useState('');

  // 12 Restaurant tables for Floor View Layout
  const [tables, setTables] = useState([
    { id: 'Table 1', capacity: 2, status: 'Occupied', guest: 'Marcus Aurelius' },
    { id: 'Table 2', capacity: 4, status: 'Occupied', guest: 'Meera Nair' },
    { id: 'Table 3', capacity: 4, status: 'Occupied', guest: 'Elena Rodriguez' },
    { id: 'Table 4', capacity: 6, status: 'Occupied', guest: 'Aarav Sharma' },
    { id: 'Table 5', capacity: 2, status: 'Vacant', guest: '' },
    { id: 'Table 6', capacity: 4, status: 'Vacant', guest: '' },
    { id: 'Table 7', capacity: 4, status: 'Occupied', guest: 'David Chen' },
    { id: 'Table 8', capacity: 2, status: 'Vacant', guest: '' },
    { id: 'Table 9', capacity: 2, status: 'Occupied', guest: 'Ananya Roy' },
    { id: 'Table 10', capacity: 4, status: 'Vacant', guest: '' },
    { id: 'Table 11', capacity: 2, status: 'Occupied', guest: 'David Miller' },
    { id: 'Table 12', capacity: 8, status: 'Vacant', guest: '' },
  ]);

  const handleSmsNotify = (item: WaitlistItem) => {
    onUpdateWaitlistStatus(item.id, 'Notified');
    setSmsNotification(`SMS SENT to ${item.name} (${item.phone}): "Your table is ready at Zaykedar! Please proceed to the host desk within 5 minutes."`);
    setTimeout(() => {
      setSmsNotification('');
    }, 4500);
  };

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

  const handleSeatPartyToTable = (tableId: string) => {
    if (!selectedWaitlistId) {
      alert('Please select a party from the waitlist first!');
      return;
    }
    const party = waitlist.find(w => w.id === selectedWaitlistId);
    if (!party) return;

    // Update table local state
    setTables(prev => prev.map(t => {
      if (t.id === tableId) {
        return { ...t, status: 'Occupied', guest: party.name };
      }
      return t;
    }));

    onSeatParty(selectedWaitlistId, tableId);
    setSelectedWaitlistId('');
  };

  return (
    <div id="waitlist_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E2B659] selection:text-black">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E2B659]/10 border border-[#E2B659]/20 text-[#E2B659] rounded-lg">
              <UtensilsCrossed size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E2B659] uppercase tracking-wider">Hostess Deck</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Waitlist & Table Allocations
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Track walk-ins, send SMS notifications, and seat parties visually on the interactive digital floor grid.
          </p>
        </div>

        <button 
          onClick={() => setIsFormOpen(true)}
          className="px-4 py-2 bg-[#E2B659] hover:bg-[#c99a3c] text-black text-xs font-mono font-bold rounded-lg flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Plus size={14} strokeWidth={3} />
          <span>ADD WALK-IN PARTY</span>
        </button>
      </div>

      {/* SMS notification banners */}
      {smsNotification && (
        <div className="bg-[#1C160F] border border-[#3E2F1F] p-4 rounded-xl text-xs font-mono text-[#E2B659] animate-pulse flex items-center gap-2 shadow-lg">
          <Sparkles size={14} />
          <span>{smsNotification}</span>
        </div>
      )}

      {/* Waitlist Form Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-[#070A13]/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#0D1322] border border-[#202E45] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h3 className="font-sans font-bold text-white text-base tracking-tight flex items-center gap-2 border-b border-[#202E45]/60 pb-3">
              <UtensilsCrossed size={16} className="text-[#E2B659]" /> Add Waitlist Walk-In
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
                  className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659] transition-colors"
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
                    className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659] transition-colors"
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
                    className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Seating Preferences / Notes</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Patio requested, high chair needed..."
                  className="w-full h-20 bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659] transition-colors resize-none"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-[#E2B659] hover:bg-[#c99a3c] text-black font-semibold text-xs font-mono py-2.5 rounded-lg cursor-pointer transition-colors text-center"
                >
                  ADD Walk-In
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

      {/* Main Waitlist & Floor View Splits */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Walk-in Waitlist Queue (Col-span 5) */}
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-5 flex flex-col justify-between min-h-[460px]">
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
                            ? 'bg-[#152035] border-[#E2B659] ring-2 ring-[#E2B659]/10' 
                            : 'bg-[#111827]/45 border-[#202E45]/60 hover:border-[#E2B659]/30'
                        }`}
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <h5 className="text-xs font-sans font-bold text-white flex items-center gap-1.5">
                              {item.name}
                              <span className="text-[9px] font-mono font-medium text-gray-500 px-1 py-0.2 bg-[#1A253D] rounded">
                                P:{item.size}
                              </span>
                            </h5>
                            <p className="text-[10px] font-mono text-gray-400 mt-1 flex items-center gap-1">
                              <Clock size={10} /> Added {item.timeAdded} • Est. wait: <span className="text-[#E2B659] font-bold">{item.estWaitTime} mins</span>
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
                                onClick={(e) => { e.stopPropagation(); handleSmsNotify(item); }}
                                className="px-2 py-1 bg-[#E2B659]/10 hover:bg-[#E2B659]/20 border border-[#E2B659]/20 text-[#E2B659] text-[9px] font-mono font-bold rounded cursor-pointer transition-colors"
                              >
                                SMS NOTIFY
                              </button>
                            )}
                            {item.status === 'Notified' && (
                              <span className="text-[9px] font-mono bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                                <Bell size={10} /> NOTIFIED
                              </span>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <div className="mt-3 pt-3 border-t border-[#202E45]/60 text-[9px] font-mono text-amber-500 font-bold animate-pulse">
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
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-7 flex flex-col justify-between min-h-[460px]">
          <div>
            <div className="flex justify-between items-start mb-6">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Interactive Digital Floor Plan</h4>
                <p className="text-xs text-gray-400 mt-1">Live grid mapping restaurant seating availability.</p>
              </div>
              <div className="flex gap-4 text-[10px] font-mono">
                <span className="flex items-center gap-1 text-gray-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#131B2E] border border-[#202E45]"></span> Vacant
                </span>
                <span className="flex items-center gap-1 text-red-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500/10 border border-red-500/30"></span> Occupied
                </span>
              </div>
            </div>

            {/* 2D Grid Representation */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 p-4 border border-[#202E45]/40 rounded-xl bg-[#090D18]/40 h-80 overflow-y-auto custom-scrollbar">
              {tables.map((tbl) => {
                const isVacant = tbl.status === 'Vacant';
                return (
                  <button
                    key={tbl.id}
                    onClick={() => isVacant && handleSeatPartyToTable(tbl.id)}
                    className={`p-3.5 rounded-xl border flex flex-col justify-between items-start text-left h-24 transition-all relative ${
                      isVacant 
                        ? 'bg-[#131B2E]/50 border-[#202E45]/60 hover:border-[#E2B659] hover:bg-[#1A253D]/40 cursor-pointer' 
                        : 'bg-red-500/5 border-red-500/15 cursor-not-allowed'
                    }`}
                  >
                    <div className="w-full flex justify-between items-center">
                      <span className="font-mono text-xs font-bold text-white">{tbl.id}</span>
                      <span className="text-[9px] font-mono font-medium text-gray-500 bg-[#1A253D] px-1 py-0.2 rounded">
                        Cap: {tbl.capacity}
                      </span>
                    </div>

                    <div className="mt-2.5">
                      {isVacant ? (
                        <span className="text-[10px] font-mono font-bold text-emerald-400">VACANT</span>
                      ) : (
                        <div>
                          <p className="text-[10px] font-sans font-bold text-gray-300 truncate max-w-[110px]">{tbl.guest}</p>
                          <span className="text-[8px] font-mono text-red-400 font-bold uppercase tracking-widest mt-0.5 block">Seated</span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="text-[10px] font-mono text-gray-500 uppercase mt-4 pt-4 border-t border-[#202E45]/30 flex justify-between">
            <span>* Double tap walk-in cards to eject from queue</span>
            <span>Est. Availability: 5 Tables vacant</span>
          </div>
        </div>
      </div>
    </div>
  );
}
