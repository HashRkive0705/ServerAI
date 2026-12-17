import { useMemo, useState } from 'react';
import {
  ChefHat,
  Check,
  Clock,
  AlertTriangle,
  MapPin,
  UserCheck,
  UserX,
  CalendarX,
  LogIn,
  LogOut
} from 'lucide-react';
import { Order, Staff, StaffAttendance } from '../types';
import { isTimesheetDate, staffAttendanceRecord } from '../lib/timesheet';
import { venueBusinessDay } from '../lib/venueBusinessDay';

interface KitchenDisplayScreenProps {
  orders: Order[];
  staff: Staff[];
  attendance: StaffAttendance[];
  userRole: string;
  feedError: string | null;
  onRefreshTickets: () => void;
  onCompleteItem: (orderId: string, lineIndex: number) => void;
  onUpdateOrderStatus: (orderId: string, status: Order['status']) => void;
  onToggleStaffShift: (staffId: string) => void;
  onExportTimesheet: (from: string, through: string) => Promise<string>;
  attendanceTimeZone: string;
  attendanceSettingsReady: boolean;
  onUpdateAttendanceTimeZone: (timeZone: string) => Promise<void>;
  onSetStaffAttendance: (
    staffId: string,
    status: StaffAttendance['status']
  ) => void;
}

export default function KitchenDisplayScreen({
  orders,
  staff,
  attendance,
  userRole,
  feedError,
  onRefreshTickets,
  onCompleteItem,
  onUpdateOrderStatus,
  onToggleStaffShift,
  onExportTimesheet,
  attendanceTimeZone,
  attendanceSettingsReady,
  onUpdateAttendanceTimeZone,
  onSetStaffAttendance
}: KitchenDisplayScreenProps) {
  const activeOrders = orders.filter(
    o => o.status === 'Preparing' || o.status === 'Pending'
  );

  const kitchenItems: {
    orderId: string;
    customerName: string;
    tableNo: string;
    itemName: string;
    lineIndex: number;
    quantity: number;
    specialInstructions?: string;
    receivedTime: string;
  }[] = [];

  activeOrders.forEach(order => {
    order.items.forEach((item, lineIndex) => {
      if (item.completedAt) return;
      kitchenItems.push({
        orderId: order.id,
        customerName: order.customerName,
        tableNo: order.tableNo,
        itemName: item.name,
        lineIndex,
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

  const isManager = userRole === 'admin' || userRole === 'manager';

  const today = venueBusinessDay(new Date(), attendanceTimeZone);
  const [exportFrom, setExportFrom] = useState(today);
  const [exportThrough, setExportThrough] = useState(today);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [zoneDraft, setZoneDraft] = useState<string | null>(null);
  const [savingZone, setSavingZone] = useState(false);
  const [zoneError, setZoneError] = useState(false);
  const saveTimeZone = async () => {
    if (!zoneDraft?.trim()) return;
    setSavingZone(true);
    setZoneError(false);
    try {
      await onUpdateAttendanceTimeZone(zoneDraft.trim());
      setZoneDraft(null);
    } catch {
      setZoneError(true);
    } finally {
      setSavingZone(false);
    }
  };
  const downloadTimesheet = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const csv = await onExportTimesheet(exportFrom, exportThrough);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `timesheet-${exportFrom}-to-${exportThrough}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  const getAttendance = (staffId: string) =>
    staffAttendanceRecord(attendance, staffId, today);

  const onDutyCount = useMemo(
    () => staff.filter(member => member.status === 'ON SHIFT').length,
    [staff]
  );

  const formatAttendanceTime = (value: string | null | undefined) => {
    if (!value) return '—';

    return new Date(value).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: attendanceTimeZone
    });
  };

  return (
    <div
      id="kitchen_screen"
      className="space-y-8 animate-fade-in p-8 selection:bg-[#E6B94F] selection:text-black"
    >
      {/* Header Panel */}
      <div className="flex justify-between items-center border-b border-[#285044]/40 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-[#E6B94F]/10 border border-[#E6B94F]/20 text-[#E6B94F] rounded-lg">
              <ChefHat size={18} />
            </span>
            <span className="font-mono text-xs font-bold text-[#E6B94F] uppercase tracking-wider">
              Back Of House
            </span>
          </div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight mt-1.5">
            Kitchen Display System (KDS)
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Real-time culinary ticket monitoring, prep timers, station line optimization, and staff attendance.
          </p>
        </div>

        <div className="flex gap-4 text-xs font-mono">
          <span className="flex items-center gap-1.5 text-[#E6B94F] bg-[#E6B94F]/10 px-3 py-1 rounded-full border border-[#E6B94F]/30">
            <Clock size={12} /> Live Kitchen
          </span>
        </div>
      </div>

      {feedError && <div role="alert" className="flex items-center gap-4 text-sm text-amber-300">
        <p>{feedError}</p>
        <button type="button" onClick={onRefreshTickets} className="underline">Retry kitchen feed</button>
      </div>}

      {/* Grid of Station Lanes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {['HOT LINE CORE', 'TANDOOR & OVEN', 'BAR & PASTRY'].map(station => {
          const itemsForStation = kitchenItems.filter(
            item => getStation(item.itemName) === station
          );

          return (
            <div
              key={station}
              className="bg-[#123127]/90 border border-[#285044]/80 rounded-xl overflow-hidden flex flex-col justify-between min-h-[450px]"
            >
              <div>
                <div className="p-4 bg-[#1B4035]/40 border-b border-[#285044]/40 flex justify-between items-center">
                  <h4 className="font-mono text-xs font-bold text-[#E6B94F] tracking-wider">
                    {station}
                  </h4>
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
                    itemsForStation.map(item => (
                      <div
                        key={`${item.orderId}:${item.lineIndex}`}
                        className="p-4 bg-[#102A24]/50 border border-[#285044]/40 rounded-xl space-y-3 relative group hover:border-[#E6B94F]/30 transition-all"
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <span className="text-[10px] font-mono text-gray-500 font-bold block">
                              {item.orderId}
                            </span>
                            <h5 className="text-sm font-sans font-extrabold text-white mt-0.5">
                              {item.quantity}x{' '}
                              <span className="text-[#E6B94F]">
                                {item.itemName}
                              </span>
                            </h5>
                          </div>
                          <span className="text-[10px] font-mono font-bold text-gray-400 flex items-center gap-1">
                            <Clock size={10} /> {item.receivedTime}
                          </span>
                        </div>

                        <div className="flex justify-between items-center pt-2.5 border-t border-[#285044]/30">
                          <span className="text-[10px] font-mono text-gray-400 flex items-center gap-1">
                            <MapPin size={10} /> {item.tableNo}
                          </span>

                          <button
                            disabled={Boolean(feedError)}
                            onClick={() =>
                              onCompleteItem(item.orderId, item.lineIndex)
                            }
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

              <div className="p-4 border-t border-[#285044]/30 bg-[#071612]/40 text-[9px] font-mono text-gray-500 uppercase tracking-tight">
                Mark each item done as it leaves the station.
              </div>
            </div>
          );
        })}
      </div>

      {/* Staff Attendance */}
      {isManager && <section className="bg-[#0D251F] border border-[#285044]/80 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#285044]/50 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <UserCheck size={18} className="text-[#E6B94F]" />
              <span className="font-mono text-xs font-bold text-[#E6B94F] uppercase tracking-wider">
                Staff Attendance
              </span>
            </div>
            <h3 className="text-xl font-bold text-white mt-1">
              Staff On Duty
            </h3>
            <p className="text-xs text-gray-400 mt-1">
              {onDutyCount} of {staff.length} staff currently on shift.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-gray-500 uppercase">
              Today
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-[#E6B94F]/10 border border-[#E6B94F]/20 text-[#E6B94F] text-xs font-mono font-bold">
              {today}
            </span>
            <label className="text-xs text-gray-300">
              Timesheet from
              <input type="date" value={exportFrom} max={today} disabled={exporting}
                onChange={event => setExportFrom(event.target.value)} className="ml-2 rounded bg-[#102A24] p-1" />
            </label>
            <label className="text-xs text-gray-300">
              Through
              <input type="date" value={exportThrough} min={exportFrom} max={today} disabled={exporting}
                onChange={event => setExportThrough(event.target.value)} className="ml-2 rounded bg-[#102A24] p-1" />
            </label>
            <button type="button" onClick={() => void downloadTimesheet()} disabled={!attendanceSettingsReady || exporting || exportFrom > exportThrough || !isTimesheetDate(exportFrom, new Date(), attendanceTimeZone) || !isTimesheetDate(exportThrough, new Date(), attendanceTimeZone)}
              className="rounded-lg border border-[#285044] px-3 py-1.5 text-xs text-white disabled:opacity-50">
              {exporting ? 'Exporting…' : 'Download CSV'}
            </button>
            {exportError && <p role="alert" className="text-xs text-red-300">Timesheet export failed. Try again.</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 px-5 pt-4 text-xs text-gray-300">
          <label>
            Attendance time zone
            <input type="text" value={zoneDraft ?? attendanceTimeZone}
              onChange={event => setZoneDraft(event.target.value)}
              disabled={!attendanceSettingsReady || savingZone} placeholder="Asia/Kolkata"
              className="ml-2 rounded bg-[#102A24] p-1" />
          </label>
          <button type="button" onClick={() => void saveTimeZone()}
            disabled={!attendanceSettingsReady || savingZone || !zoneDraft?.trim() || zoneDraft.trim() === attendanceTimeZone}
            className="rounded-lg border border-[#285044] px-3 py-1.5 disabled:opacity-50">
            {savingZone ? 'Saving…' : 'Save time zone'}
          </button>
          {zoneError && <p role="alert" className="text-red-300">Could not save the venue time zone. Use a name such as Asia/Kolkata.</p>}
        </div>

        <div className="p-5 grid grid-cols-1 xl:grid-cols-2 gap-4">
          {staff.length === 0 ? (
            <div className="xl:col-span-2 text-center py-10 text-sm text-gray-500">
              No staff records available.
            </div>
          ) : (
            staff.map(member => {
              const record = getAttendance(member.id);

              return (
                <div
                  key={member.id}
                  className="bg-[#102A24]/70 border border-[#285044]/50 rounded-xl p-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#1B4035] border border-[#285044] flex items-center justify-center overflow-hidden shrink-0">
                        {member.avatar ? (
                          <img
                            src={member.avatar}
                            alt={member.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-sm font-bold text-[#E6B94F]">
                            {member.name.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-white truncate">
                          {member.name}
                        </h4>
                        <p className="text-[10px] font-mono text-gray-500 uppercase mt-0.5">
                          {member.role} · {member.section}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 px-2 py-1 rounded-full text-[9px] font-mono font-bold uppercase border ${
                        member.status === 'ON SHIFT'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-gray-500/10 text-gray-400 border-gray-500/20'
                      }`}
                    >
                      {member.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-4">
                    <div className="bg-[#071612]/70 rounded-lg p-2 border border-[#285044]/30">
                      <span className="block text-[8px] font-mono text-gray-500 uppercase">
                        Status
                      </span>
                      <span className="block text-[10px] text-white font-semibold mt-1">
                        {record?.status ?? 'Not marked'}
                      </span>
                    </div>
                    <div className="bg-[#071612]/70 rounded-lg p-2 border border-[#285044]/30">
                      <span className="block text-[8px] font-mono text-gray-500 uppercase">
                        Check In
                      </span>
                      <span className="block text-[10px] text-white font-semibold mt-1">
                        {formatAttendanceTime(record?.checkIn)}
                      </span>
                    </div>
                    <div className="bg-[#071612]/70 rounded-lg p-2 border border-[#285044]/30">
                      <span className="block text-[8px] font-mono text-gray-500 uppercase">
                        Check Out
                      </span>
                      <span className="block text-[10px] text-white font-semibold mt-1">
                        {formatAttendanceTime(record?.checkOut)}
                      </span>
                    </div>
                  </div>

                  {isManager ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
                      <button
                        onClick={() => onSetStaffAttendance(member.id, 'Present')}
                        className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500 hover:text-black text-emerald-400 border border-emerald-500/20 text-[9px] font-mono font-bold transition-colors cursor-pointer"
                      >
                        <UserCheck size={12} /> PRESENT
                      </button>

                      <button
                        onClick={() => onSetStaffAttendance(member.id, 'Absent')}
                        className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-red-500/10 hover:bg-red-500 hover:text-white text-red-400 border border-red-500/20 text-[9px] font-mono font-bold transition-colors cursor-pointer"
                      >
                        <UserX size={12} /> ABSENT
                      </button>

                      <button
                        onClick={() => onSetStaffAttendance(member.id, 'Leave')}
                        className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-amber-500/10 hover:bg-amber-500 hover:text-black text-amber-400 border border-amber-500/20 text-[9px] font-mono font-bold transition-colors cursor-pointer"
                      >
                        <CalendarX size={12} /> LEAVE
                      </button>

                      <button
                        onClick={() => onToggleStaffShift(member.id)}
                        className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-[#E6B94F]/10 hover:bg-[#E6B94F] hover:text-black text-[#E6B94F] border border-[#E6B94F]/20 text-[9px] font-mono font-bold transition-colors cursor-pointer"
                      >
                        {member.status === 'ON SHIFT' ? (
                          <>
                            <LogOut size={12} /> CHECK OUT
                          </>
                        ) : (
                          <>
                            <LogIn size={12} /> CHECK IN
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 flex items-center gap-2 text-[9px] font-mono text-gray-500 uppercase">
                      <Check size={12} /> Attendance is managed by a manager or admin.
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>}

      {/* Quick Tick Dispatch controller */}
      <div className="bg-[#1C160F] border border-[#3E2F1F] p-4.5 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h4 className="text-xs font-mono font-bold text-[#E6B94F] uppercase tracking-wider">
            Fast-track dispatch runner
          </h4>
          <p className="text-xs text-gray-300 leading-relaxed mt-1">
            If all dish components are completed, you can manually override the ticket timeline and dispatch instantly.
          </p>
        </div>

        <div className="flex gap-2 flex-wrap">
          {activeOrders.map(ord => (
            <button
              key={ord.id}
              disabled={Boolean(feedError)}
              onClick={() => handleBumpToReady(ord.id)}
              className="px-3 py-1.5 bg-[#E6B94F] hover:bg-[#C99B35] text-black font-semibold font-mono text-[10px] rounded cursor-pointer transition-colors"
            >
              DISPATCH {ord.id}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
