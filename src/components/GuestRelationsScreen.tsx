import React, { useState } from 'react';
import { Users, Search, Star, MessageSquare, Plus, Mail, Phone, CalendarDays, ThumbsUp } from 'lucide-react';
import { Guest } from '../types';

interface GuestRelationsScreenProps {
  guests: Guest[];
  onAddGuest: (guest: Omit<Guest, 'id'>) => void;
  onUpdateGuestPreferences: (id: string, preferences: string[]) => void;
}

export default function GuestRelationsScreen({
  guests,
  onAddGuest,
  onUpdateGuestPreferences
}: GuestRelationsScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'All' | 'VIP' | 'Platinum' | 'Gold' | 'Regular'>('All');
  const [selectedGuest, setSelectedGuest] = useState<Guest | null>(null);
  
  // Custom preference input
  const [newPreference, setNewPreference] = useState('');
  
  // Create Guest Modal State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [tier, setTier] = useState<Guest['tier']>('Regular');

  const filteredGuests = guests.filter(g => {
    const matchesTier = tierFilter === 'All' || g.tier === tierFilter;
    const matchesSearch = g.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          g.email.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          g.phone.includes(searchQuery);
    return matchesTier && matchesSearch;
  });

  const getTierColor = (tier: Guest['tier']) => {
    switch (tier) {
      case 'VIP': return 'bg-amber-500/15 border-amber-500/40 text-[#E2B659]';
      case 'Platinum': return 'bg-purple-500/15 border-purple-500/40 text-purple-400';
      case 'Gold': return 'bg-yellow-500/10 border-yellow-500/30 text-yellow-500';
      case 'Regular': return 'bg-gray-500/10 border-gray-500/30 text-gray-400';
    }
  };

  const handleAddPreference = (guestId: string) => {
    if (!newPreference.trim() || !selectedGuest) return;
    const updatedPrefs = [...selectedGuest.preferences, newPreference.trim()];
    onUpdateGuestPreferences(guestId, updatedPrefs);
    setSelectedGuest({ ...selectedGuest, preferences: updatedPrefs });
    setNewPreference('');
  };

  const handleRemovePreference = (guestId: string, idx: number) => {
    if (!selectedGuest) return;
    const updatedPrefs = selectedGuest.preferences.filter((_, i) => i !== idx);
    onUpdateGuestPreferences(guestId, updatedPrefs);
    setSelectedGuest({ ...selectedGuest, preferences: updatedPrefs });
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !phone || !email) return;
    onAddGuest({
      name,
      phone,
      email,
      visits: 1,
      avgSpend: 1500,
      tier,
      preferences: [],
      lastVisit: 'Today'
    });
    setName('');
    setPhone('');
    setEmail('');
    setTier('Regular');
    setIsFormOpen(false);
  };

  return (
    <div id="guest_relations_screen" className="space-y-8 animate-fade-in p-8 selection:bg-[#E2B659] selection:text-black">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E2B659]/10 border border-[#E2B659]/20 text-[#E2B659] rounded-lg">
              <Users size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E2B659] uppercase tracking-wider">CRM Dashboard</span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Guest Relations & Loyalty
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Build lasting diner relationships through micro-tracked dining analytics and VIP profile indexing.
          </p>
        </div>

        <button 
          onClick={() => setIsFormOpen(true)}
          className="px-4 py-2 bg-[#E2B659] hover:bg-[#c99a3c] text-black text-xs font-mono font-bold rounded-lg flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Plus size={14} strokeWidth={3} />
          <span>ADD LOYALTY PROFILE</span>
        </button>
      </div>

      {/* KPI Cards row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-5 rounded-xl">
          <span className="text-[10px] font-mono text-gray-500 uppercase block tracking-wider">Total guests directory</span>
          <h3 className="text-2xl font-sans font-bold text-white mt-2">4,282</h3>
          <span className="text-[10px] font-mono text-emerald-400 mt-1 uppercase tracking-tight block">
            +1.4% Monthly growth
          </span>
        </div>

        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-5 rounded-xl">
          <span className="text-[10px] font-mono text-gray-500 uppercase block tracking-wider">Retention Rate</span>
          <h3 className="text-2xl font-sans font-bold text-white mt-2">78.2%</h3>
          <span className="text-[10px] font-mono text-emerald-400 mt-1 uppercase tracking-tight block">
            +1.1% over last Qtr
          </span>
        </div>

        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-5 rounded-xl">
          <span className="text-[10px] font-mono text-gray-500 uppercase block tracking-wider">New Sign-Ups (MTD)</span>
          <h3 className="text-2xl font-sans font-bold text-white mt-2">184</h3>
          <span className="text-[10px] font-mono text-emerald-400 mt-1 uppercase tracking-tight block">
            Acquisition targets met
          </span>
        </div>

        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-5 rounded-xl">
          <span className="text-[10px] font-mono text-gray-500 uppercase block tracking-wider">Avg Spend per visit</span>
          <h3 className="text-2xl font-sans font-bold text-white mt-2">₹3,450</h3>
          <span className="text-[10px] font-mono text-emerald-400 mt-1 uppercase tracking-tight block">
            +8.2% basket upgrade
          </span>
        </div>
      </div>

      {/* AI Hospitality Insights Card */}
      <div className="p-4 bg-[#1C160F] border border-[#3E2F1F] rounded-xl flex gap-3.5 items-start">
        <span className="p-1.5 bg-[#E2B659]/10 border border-[#E2B659]/20 text-[#E2B659] rounded-lg">
          <Star size={16} />
        </span>
        <div>
          <h4 className="text-xs font-mono font-bold text-[#E2B659] uppercase tracking-wider">AI Hospitality Advisory</h4>
          <p className="text-xs text-gray-300 leading-relaxed mt-1">
            "Aarav Sharma and David Chen are highly correlated to prefer gourmet pairings. Recommend deploying a complimentary <strong className="text-white font-medium">Mango Lassi</strong> to Aarav upon table assignment to increase fine-dining satisfaction score."
          </p>
        </div>
      </div>

      {/* Add Guest Profile Form Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-[#070A13]/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#0D1322] border border-[#202E45] rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="font-sans font-bold text-white text-base tracking-tight flex items-center gap-2 border-b border-[#202E45]/60 pb-3">
              <Star size={16} className="text-[#E2B659]" /> Add CRM Guest Record
            </h3>

            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Guest Full Name</label>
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
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Phone Contact</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. +1 (555) 345-6789"
                    className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659] transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. liam@corp.com"
                    className="w-full bg-[#131B2E] border border-[#202E45] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E2B659] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1.5">Loyalty Tier Selection</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['Regular', 'Gold', 'Platinum', 'VIP'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTier(t)}
                      className={`py-2 px-1 text-[10px] font-mono font-bold rounded-lg border transition-all cursor-pointer ${
                        tier === t
                          ? 'bg-[#E2B659] text-[#0B0F19] border-[#E2B659]'
                          : 'bg-[#131B2E] text-gray-400 border-[#202E45] hover:text-white'
                      }`}
                    >
                      {t.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-[#E2B659] hover:bg-[#c99a3c] text-black font-semibold text-xs font-mono py-2.5 rounded-lg cursor-pointer transition-colors text-center"
                >
                  SAVE GUEST PROFILE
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

      {/* Main Loyalty Catalog view */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Guest Directory table (Col-span 8) */}
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 rounded-xl overflow-hidden shadow-md lg:col-span-8 flex flex-col justify-between">
          <div>
            <div className="p-5 border-b border-[#202E45]/40 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div className="relative w-72">
                <span className="absolute left-3 top-2.5 text-gray-500">
                  <Search size={14} />
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search loyalty directory..."
                  className="w-full bg-[#111827]/80 border border-[#202E45] rounded-lg py-1.5 pl-9 pr-3 text-xs text-white focus:outline-none focus:border-[#E2B659]"
                />
              </div>

              <div className="flex gap-1.5 bg-[#131B2E] p-1 rounded-lg border border-[#202E45]/30">
                {(['All', 'VIP', 'Platinum', 'Gold', 'Regular'] as const).map((opt) => (
                  <button
                    key={opt}
                    onClick={() => setTierFilter(opt)}
                    className={`text-[10px] font-mono font-bold px-2.5 py-1.5 rounded cursor-pointer transition-colors ${
                      tierFilter === opt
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
                    <th className="p-4 pl-6">Guest Profile</th>
                    <th className="p-4">Tier Status</th>
                    <th className="p-4 text-center">Visits</th>
                    <th className="p-4 text-right">Avg Ticket</th>
                    <th className="p-4 text-center">Last Visit</th>
                    <th className="p-4 pr-6 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#202E45]/30 text-xs text-gray-300 font-sans">
                  {filteredGuests.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-gray-500">
                        No customer matches found in the active directory.
                      </td>
                    </tr>
                  ) : (
                    filteredGuests.map((gst) => (
                      <tr key={gst.id} className="hover:bg-[#111827]/20 transition-colors">
                        <td className="p-4 pl-6">
                          <div className="font-semibold text-white">{gst.name}</div>
                          <span className="text-[9px] font-mono text-gray-500 block">{gst.email}</span>
                        </td>
                        <td className="p-4">
                          <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded border ${getTierColor(gst.tier)}`}>
                            {gst.tier.toUpperCase()}
                          </span>
                        </td>
                        <td className="p-4 text-center font-mono font-bold text-white">{gst.visits}</td>
                        <td className="p-4 text-right font-mono text-white">₹{gst.avgSpend.toLocaleString()}</td>
                        <td className="p-4 text-center text-gray-400 font-medium">{gst.lastVisit}</td>
                        <td className="p-4 pr-6 text-right">
                          <button
                            onClick={() => setSelectedGuest(gst)}
                            className="text-[#E2B659] hover:underline font-mono text-xs cursor-pointer"
                          >
                            [VIEW PROFILE]
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="p-4.5 border-t border-[#202E45]/40 text-[10px] font-mono text-gray-500 uppercase">
            * Loyalty indexes synchronize daily with POS settlements.
          </div>
        </div>

        {/* Guest detail card panel (Col-span 4) */}
        <div className="bg-[#131B2E]/90 border border-[#202E45]/80 p-6 rounded-xl shadow-md lg:col-span-4 flex flex-col justify-between min-h-[400px]">
          {selectedGuest ? (
            <div className="space-y-6">
              <div className="text-center border-b border-[#202E45]/40 pb-5">
                <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#202E45] to-[#E2B659]/10 border border-[#202E45] flex items-center justify-center mx-auto text-xl font-bold font-sans text-[#E2B659] uppercase shadow-inner">
                  {selectedGuest.name.charAt(0)}
                </div>
                <h4 className="font-sans font-bold text-white text-base tracking-tight mt-3">{selectedGuest.name}</h4>
                <span className={`inline-block text-[9px] font-mono font-bold px-2 py-0.5 rounded border uppercase mt-1.5 ${getTierColor(selectedGuest.tier)}`}>
                  {selectedGuest.tier} Loyalty
                </span>
              </div>

              <div className="space-y-4">
                <div className="space-y-2 text-xs font-mono text-gray-400">
                  <div className="flex justify-between">
                    <span>Contact Phone:</span>
                    <strong className="text-white font-medium">{selectedGuest.phone}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Loyalty Number:</span>
                    <strong className="text-white font-medium">{selectedGuest.id}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Visits Index:</span>
                    <strong className="text-white font-medium">{selectedGuest.visits}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Est Total Spend:</span>
                    <strong className="text-[#E2B659] font-bold">₹{(selectedGuest.visits * selectedGuest.avgSpend).toLocaleString()}</strong>
                  </div>
                </div>

                <div className="border-t border-[#202E45]/30 pt-4">
                  <h5 className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider mb-2.5">Preferences & Gastronomy Logs</h5>
                  
                  <div className="flex flex-wrap gap-1.5">
                    {selectedGuest.preferences.map((pref, idx) => (
                      <span 
                        key={idx} 
                        className="bg-[#1C2436] border border-[#2E3C56] text-[10px] text-gray-300 font-sans font-medium py-1 px-2.5 rounded-full flex items-center gap-1.5"
                      >
                        {pref}
                        <button 
                          onClick={() => handleRemovePreference(selectedGuest.id, idx)}
                          className="hover:text-red-400 font-mono text-[9px] font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>

                  {/* Add preferences inline */}
                  <div className="flex gap-2 mt-4">
                    <input
                      type="text"
                      value={newPreference}
                      onChange={(e) => setNewPreference(e.target.value)}
                      placeholder="Add preference tag..."
                      className="flex-1 bg-[#111827]/80 border border-[#202E45] rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-[#E2B659]"
                    />
                    <button
                      onClick={() => handleAddPreference(selectedGuest.id)}
                      className="bg-[#E2B659] hover:bg-[#c99a3c] text-black px-3 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors"
                    >
                      ADD
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6 border border-dashed border-[#202E45]/80 rounded-xl py-16">
              <span className="w-12 h-12 rounded-full bg-[#131B2E] flex items-center justify-center text-gray-500 mb-4">
                <Users size={20} />
              </span>
              <h4 className="font-sans font-semibold text-gray-300 text-sm">No Profile Selected</h4>
              <p className="text-xs text-gray-500 mt-1 max-w-[200px]">
                Select a guest from the loyalty list to view or edit their preferences logs.
              </p>
            </div>
          )}

          <div className="pt-4"></div>
        </div>
      </div>
    </div>
  );
}
