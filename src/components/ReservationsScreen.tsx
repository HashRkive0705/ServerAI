import React, { useState } from 'react';
import { Calendar, Users, Phone, FileText, Check, Ban, Plus, Clock, Search, MapPin } from 'lucide-react';
import { Reservation } from '../types';

interface ReservationsScreenProps {
  reservations: Reservation[];
  onSeatReservation: (reservationId: string) => void;
  onCompleteReservation: (reservationId: string) => void;
  onStartReservationOrder: (reservationId: string) => void;
  onCancelReservation: (reservationId: string) => void;
onAddReservation?: (
  reservation: Omit<Reservation, 'id'>
) => Promise<void>;
}

export default function ReservationsScreen({
  reservations,
  onSeatReservation,
  onCompleteReservation,
  onStartReservationOrder,
  onCancelReservation,
  onAddReservation
}: ReservationsScreenProps) {

  const [activeTab, setActiveTab] = useState<'Daily' | 'Weekly' | 'Monthly'>('Daily');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Expected' | 'Seated' | 'Cancelled'>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Booking Form Modal State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [tableNo, setTableNo] = useState('Table 1');
  const [time, setTime] = useState('19:00');
  const [notes, setNotes] = useState('');



  const filteredReservations = reservations.filter(res => {
    const matchesStatus = statusFilter === 'All' || res.status === statusFilter;
    const matchesSearch = res.guestName.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          res.phone.includes(searchQuery) ||
                          res.tableNo.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const seatedCount = reservations.filter(r => r.status === 'Seated').length;
  const expectedCount = reservations.filter(r => r.status === 'Expected').length;
  const cancelledCount = reservations.filter(r => r.status === 'Cancelled').length;

const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault()

  if (!guestName || !phone) return

  if (onAddReservation) {
    await onAddReservation({
      guestName,
      phone,
      partySize: Number(partySize),
      tableNo,
      time,
      status: 'Expected',
      notes: notes || undefined
    })
  }

  setGuestName('')
  setPhone('')
  setTime('19:00')
  setPartySize(2)
  setTableNo('Table 1')
  setNotes('')
  setIsFormOpen(false)
}

  return (
    <div id="reservations_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E6B94F] selection:text-black">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E6B94F]/10 border border-[#E6B94F]/20 text-[#E6B94F] rounded-lg">
              <Calendar size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E6B94F] uppercase tracking-wider">Fine Dining</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Zaykedar Reservations
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Real-time floor scheduling, guest arrivals, and cover forecasts.
          </p>
        </div>

        <button 
          onClick={() => setIsFormOpen(true)}
          className="px-4 py-2 bg-[#E6B94F] hover:bg-[#C99B35] text-black text-xs font-mono font-bold rounded-lg flex items-center gap-2 cursor-pointer transition-colors shadow-lg shadow-[#E6B94F]/10"
        >
          <Plus size={14} strokeWidth={3} />
          <span>BOOK A TABLE</span>
        </button>
      </div>

      {/* Summary KPI Cards & Interactive Tabs */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
        {/* Navigation Tabs (Col-span 5) */}
        <div className="md:col-span-5 bg-[#123127] p-1.5 rounded-xl border border-[#285044]/40 flex gap-2">
          {(['Daily', 'Weekly', 'Monthly'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 font-mono text-xs font-bold py-2 px-3 rounded-lg cursor-pointer transition-colors text-center ${
                activeTab === tab
                  ? 'bg-[#E6B94F] text-[#0A211B]'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              {tab.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Counts indicators (Col-span 7) */}
        <div className="md:col-span-7 flex flex-wrap gap-4 justify-between md:justify-end">
          <div className="bg-[#123127]/60 border border-[#285044]/40 px-4 py-2.5 rounded-lg flex items-center gap-3">
            <div className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse"></div>
            <div>
              <span className="text-[10px] font-mono text-gray-500 uppercase block leading-none">Expected</span>
              <span className="text-sm font-mono font-bold text-white mt-1 block">{expectedCount} parties</span>
            </div>
          </div>
          <div className="bg-[#123127]/60 border border-[#285044]/40 px-4 py-2.5 rounded-lg flex items-center gap-3">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500"></div>
            <div>
              <span className="text-[10px] font-mono text-gray-500 uppercase block leading-none">Seated</span>
              <span className="text-sm font-mono font-bold text-white mt-1 block">{seatedCount} parties</span>
            </div>
          </div>
          <div className="bg-[#123127]/60 border border-[#285044]/40 px-4 py-2.5 rounded-lg flex items-center gap-3">
            <div className="w-1.5 h-1.5 rounded-full bg-red-500"></div>
            <div>
              <span className="text-[10px] font-mono text-gray-500 uppercase block leading-none">Cancelled</span>
              <span className="text-sm font-mono font-bold text-white mt-1 block">{cancelledCount} parties</span>
            </div>
          </div>
        </div>
      </div>

      {/* Reservation Form Modal Pop-up (styled inline for reliability) */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-[#061A16]/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-[#0D2821] border border-[#285044] rounded-2xl w-full max-w-lg p-6 space-y-5 shadow-2xl">
            <div className="flex justify-between items-center border-b border-[#285044]/60 pb-3">
              <h3 className="font-sans font-bold text-white text-base tracking-tight flex items-center gap-2">
                <Calendar size={18} className="text-[#E6B94F]" /> Create Fine Dining Booking
              </h3>
              <button 
                onClick={() => setIsFormOpen(false)}
                className="text-gray-400 hover:text-white transition-colors font-mono text-sm cursor-pointer"
              >
                [CLOSE]
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Guest Name</label>
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="e.g. Kavita Patel"
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Contact Phone</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. +91 98234 56789"
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Preferred Time</label>
                  <input
                    type="time"
                    required
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Party Size</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    required
                    value={partySize}
                    onChange={(e) => setPartySize(Number(e.target.value))}
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Assign Table</label>
                  <select
                    value={tableNo}
                    onChange={(e) => setTableNo(e.target.value)}
                    className="w-full bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors"
                  >
                    {['Table 1', 'Table 2', 'Table 3', 'Table 4', 'Table 5', 'Table 6', 'Table 7', 'Table 12'].map((tbl) => (
                      <option key={tbl} value={tbl}>{tbl}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Dietary Notes / Requests</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Allergies, anniversaries, location request..."
                  className="w-full h-20 bg-[#123127] border border-[#285044] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E6B94F] transition-colors resize-none"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-[#E6B94F] hover:bg-[#C99B35] text-black font-semibold text-xs font-mono py-2.5 rounded-lg cursor-pointer transition-colors text-center"
                >
                  SAVE RESERVATION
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

      {/* Timeline view block */}
      <div className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl">
        <h4 className="text-xs font-mono font-bold text-gray-400 uppercase tracking-wider mb-4">Seating Timeline Overview</h4>
        <div className="relative border border-[#285044]/40 rounded-xl bg-[#081C17]/60 p-4">
          {/* Current Time Indicator line */}
          <div className="absolute left-[45%] top-0 bottom-0 w-0.5 bg-red-500 z-10 opacity-75">
            <span className="absolute -top-6 -translate-x-1/2 bg-red-500 text-white font-mono text-[9px] px-1 py-0.5 rounded shadow">
              19:25 LIVE
            </span>
          </div>

          <div className="grid grid-cols-6 text-center text-[10px] font-mono text-gray-400 pb-3 border-b border-[#285044]/30">
            <span>17:00</span>
            <span>18:00</span>
            <span>19:00</span>
            <span>20:00</span>
            <span>21:00</span>
            <span>22:00</span>
          </div>

          <div className="py-4 space-y-3">
            {reservations.slice(0, 4).map((res, idx) => (
              <div key={idx} className="flex items-center justify-between text-xs font-sans">
                <div className="w-24 font-semibold text-gray-300 truncate">{res.guestName}</div>
                <div className="flex-1 mx-4 h-6 bg-[#123127] rounded-md relative border border-[#285044]/20 overflow-hidden">
                  {/* Custom Reservation Blocks scaled to time */}
                  <div 
                    className={`absolute h-full flex items-center justify-center text-[10px] font-mono font-bold px-2 rounded-md ${
                      res.status === 'Seated' 
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                        : res.status === 'Expected'
                        ? 'bg-sky-500/10 text-sky-400 border border-sky-500/20'
                        : 'bg-red-500/10 text-red-400 border border-red-500/20'
                    }`}
                    style={{
                      left: res.time.startsWith('18') ? '18%' : res.time.startsWith('19') ? '38%' : '58%',
                      width: '32%'
                    }}
                  >
                    {res.time} • {res.tableNo}
                  </div>
                </div>
                <div className="w-16 text-right font-mono text-gray-400">P: {res.partySize}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Guest Manifest Table */}
      <div className="bg-[#123127]/90 border border-[#285044]/80 rounded-xl overflow-hidden shadow-md">
        <div className="p-5 border-b border-[#285044]/40 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="relative w-80">
            <span className="absolute left-3 top-2 text-gray-500">
              <Search size={14} />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guests or tables..."
              className="w-full bg-[#102A24]/80 border border-[#285044] rounded-lg py-1.5 pl-9 pr-3 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#E6B94F]"
            />
          </div>

          <div className="flex items-center gap-2 bg-[#123127] p-1 rounded-lg border border-[#285044]/30">
            {(['All', 'Expected', 'Seated', 'Cancelled'] as const).map((opt) => (
              <button
                key={opt}
                onClick={() => setStatusFilter(opt)}
                className={`text-[10px] font-mono font-bold px-2.5 py-1.5 rounded cursor-pointer transition-colors ${
                  statusFilter === opt
                    ? 'bg-[#E6B94F] text-[#0A211B]'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {opt.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Manifest Grid */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#285044]/40 bg-[#1B4035]/30 font-mono text-[10px] font-bold text-gray-400 uppercase">
                <th className="p-4 pl-6">Guest / ID</th>
                <th className="p-4">Seating Time</th>
                <th className="p-4">Party Size</th>
                <th className="p-4">Table</th>
                <th className="p-4">Phone Contact</th>
                <th className="p-4">Special Notes</th>
                <th className="p-4">Status</th>
                <th className="p-4 pr-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#285044]/30 text-xs text-gray-300 font-sans">
              {filteredReservations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-gray-500">
                    No reservations matching current parameters.
                  </td>
                </tr>
              ) : (
                filteredReservations.map((res) => (
                  <tr key={res.id} className="hover:bg-[#102A24]/20 transition-colors">
                    <td className="p-4 pl-6 font-semibold text-white">
                      <div>{res.guestName}</div>
                      <span className="text-[9px] font-mono text-gray-500 block">{res.id}</span>
                    </td>
                    <td className="p-4 font-mono font-medium flex items-center gap-1">
                      <Clock size={12} className="text-gray-500" /> {res.time}
                    </td>
                    <td className="p-4 font-mono font-semibold">{res.partySize} covers</td>
                    <td className="p-4 font-mono flex items-center gap-1">
                      <MapPin size={12} className="text-gray-500" /> {res.tableNo}
                    </td>
                    <td className="p-4 font-mono text-gray-400">{res.phone}</td>
                    <td className="p-4 max-w-xs truncate italic text-gray-400" title={res.notes}>
                      {res.notes || 'No requests'}
                    </td>
                    <td className="p-4">
                      <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                        res.status === 'Seated'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : res.status === 'Expected'
                          ? 'bg-sky-500/10 text-sky-400 border-sky-500/20'
                          : 'bg-red-500/10 text-red-400 border-red-500/20'
                      }`}>
                        {res.status}
                      </span>
                    </td>
                    <td className="p-4 pr-6 text-right">
                      <div className="flex gap-2 justify-end">
                        {res.status === 'Expected' && (
                          <>
                            <button
                              onClick={() => onSeatReservation(res.id)}
                              className="px-2 py-1 bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-[10px] font-mono rounded cursor-pointer transition-colors"
                              title="Seat Party"
                            >
                              SEAT
                            </button>
                            <button
                              onClick={() => onCancelReservation(res.id)}
                              className="p-1 bg-red-950/40 hover:bg-red-950 border border-red-500/20 text-red-400 rounded cursor-pointer transition-colors"
                              title="Cancel Reservation"
                            >
                              <Ban size={12} />
                            </button>
                          </>
                        )}
                        {res.status === 'Seated' && (
                          <>
                            <button type="button" className="text-xs text-[#E6B94F]" onClick={() => onStartReservationOrder(res.id)}>Start order</button>
                            <button type="button" className="text-xs text-emerald-400" onClick={() => onCompleteReservation(res.id)}>Complete visit</button>
                          </>
                        )}
                        {res.status === 'Cancelled' && (
                          <span className="text-[10px] font-mono text-red-500 font-semibold uppercase tracking-tight">
                            Inactive
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
