import {
  Sparkles,
  AlertTriangle,
  HelpCircle,
  ArrowUpRight
} from 'lucide-react';
import {
  Order,
  Staff,
  InventoryItem,
  AIInsight,
  Reservation,
   StaffAttendance
} from '../types';
import { dashboardMetrics } from '../lib/dashboardMetrics';
import CoversForecast from './CoversForecast';

interface DashboardScreenProps {
  reservations?: Reservation[];
  orders: Order[];
  forecastRestaurantId?: string;
  tables: { occupied: boolean }[];
  staff: Staff[];
  inventory: InventoryItem[];
  insights: AIInsight[];
  onNavigate: (tab: string) => void;
  onToggleStaffShift: (staffId: string) => void;
  attendance: StaffAttendance[];
}

export default function DashboardScreen({
  orders,
  forecastRestaurantId,
  tables,
  staff,
  inventory,
  insights,
  onNavigate,
  onToggleStaffShift,
}: DashboardScreenProps) {
  const { sales, todayRevenue, activeOrders, occupiedTables, occupancyPercent } = dashboardMetrics(orders, tables);
  const peakSalesDay = sales.reduce((peak, day) => day.total > peak.total ? day : peak);
  const rupees = (amount: number) => amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

  const lowStockItems = inventory.filter(i => i.status === 'Critical' || i.status === 'Low Stock' || i.status === 'Out of Stock');
  const criticalCount = inventory.filter(i => i.status === 'Critical' || i.status === 'Out of Stock').length;

  const activeStaff = staff.filter(s => s.status === 'ON SHIFT');

  return (
    <div id="dashboard_screen" className="space-y-8 animate-fade-in p-4 sm:p-6 md:p-8 selection:bg-[#E6B94F] selection:text-black">
      {/* Welcome Banner */}
      <div id="dashboard_banner" className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight">
            Restaurant dashboard
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Orders, table occupancy and stock for your restaurant
          </p>
        </div>

      </div>

      {/* KPI Metrics Row */}
      <div id="dashboard_metrics_row" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Metric 1: Today's Revenue */}
        <div id="metric_revenue" className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md flex flex-col justify-between h-36">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider">Today's Revenue</span>
          </div>
          <div className="mt-4">
            <h3 className="text-2xl font-bold font-sans text-white">{rupees(todayRevenue)}</h3>
            <p className="text-[10px] font-mono text-gray-500 mt-1 uppercase tracking-tight">Paid orders opened today</p>
          </div>
        </div>

        {/* Metric 2: Active Orders */}
        <div id="metric_active_orders" className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md flex flex-col justify-between h-36">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider">Active Orders</span>
            <span className="text-amber-500 bg-amber-500/10 text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border border-amber-500/20 flex items-center gap-1">
              <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-ping"></span> Real-time
            </span>
          </div>
          <div className="mt-4">
            <h3 className="text-3xl font-extrabold font-sans text-white">{activeOrders}</h3>
            <p className="text-[10px] font-mono text-gray-500 mt-1 uppercase tracking-tight">Being prepped in kitchen</p>
          </div>
        </div>

        {/* Metric 3: Occupied Tables */}
        <div id="metric_tables" className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md flex flex-col justify-between h-36">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider">Occupied Tables</span>
            <span className="text-gray-400 font-mono text-xs font-semibold">{occupiedTables} / {tables.length}</span>
          </div>
          <div className="mt-4">
            <div className="flex items-baseline gap-1">
              <h3 className="text-2xl font-bold font-sans text-white">
                {occupancyPercent}%
              </h3>
              <span className="text-xs text-gray-400 font-sans">capacity</span>
            </div>
            {/* Visual Progress Bar */}
            <div className="w-full bg-[#285044] h-2 rounded-full mt-2.5 overflow-hidden">
              <div 
                className="bg-[#E6B94F] h-full rounded-full transition-all duration-500" 
                style={{ width: `${occupancyPercent}%` }}
              ></div>
            </div>
          </div>
        </div>

        {/* Metric 4: Low Stock Alert Card */}
        <button 
          onClick={() => onNavigate('inventory')}
          className="bg-[#0A211B] hover:bg-[#123127] border border-[#285044] p-5 rounded-xl shadow-md flex flex-col justify-between h-36 cursor-pointer text-left transition-all duration-200 group relative overflow-hidden"
        >
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-mono font-bold text-red-400 uppercase tracking-wider flex items-center gap-1">
              <AlertTriangle size={12} className="text-red-400 animate-pulse" /> Low Stock Alert
            </span>
            {criticalCount > 0 && (
              <span className="text-red-400 bg-red-400/10 text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded border border-red-500/20">
                {criticalCount} Critical
              </span>
            )}
          </div>
          <div className="mt-2 space-y-1 z-10">
            {lowStockItems.slice(0, 2).map((item, idx) => (
              <div key={idx} className="flex justify-between text-xs font-sans">
                <span className="text-gray-300 font-medium group-hover:text-white transition-colors">{item.name}</span>
                <span className="font-mono text-red-400 font-semibold">{item.currentStock} {item.unit} left</span>
              </div>
            ))}
            {lowStockItems.length > 2 && (
              <p className="text-[9px] font-mono text-gray-500 uppercase tracking-wider pt-0.5">
                + {lowStockItems.length - 2} other items require restocking
              </p>
            )}
          </div>
        </button>
      </div>

      {/* Performance Grid Row */}
      <div id="performance_grid" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Weekly Chart Panel (Col-span 7) */}
        <div id="chart_weekly" className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-7 flex flex-col justify-between min-h-[380px]">
          <div>
            <div className="flex justify-between items-start">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Weekly Sales Performance</h4>
                <p className="text-xs text-gray-400 mt-1">Paid orders by opening date over the last seven days</p>
              </div>
              <span className="text-gray-500 hover:text-white cursor-pointer"><HelpCircle size={14} /></span>
            </div>

            {/* Custom SVG/CSS Bar Chart */}
            <div className="mt-8 flex items-end justify-between h-48 px-2 border-b border-[#285044]/60 pb-2">
              {sales.map(data => (
                <div key={data.date} className="flex flex-col items-center flex-1 group" aria-label={data.label + " " + rupees(data.total)}>
                  {/* Tooltip on hover */}
                  <div className="opacity-0 group-hover:opacity-100 absolute -translate-y-12 bg-gray-950 text-white text-[10px] font-mono py-1 px-1.5 rounded pointer-events-none transition-opacity duration-200 border border-[#285044] shadow-lg">
                    {rupees(data.total)}
                  </div>
                  {/* The bar */}
                  <div className="w-8 relative bg-[#0D2821] hover:bg-[#285044] rounded-t-md overflow-hidden h-40 flex items-end">
                    <div 
                      className={`w-full rounded-t-md transition-all duration-700 ${
                        data.total > 0 && data.date === peakSalesDay.date ? 'bg-[#E6B94F] shadow-lg shadow-[#E6B94F]/10' : 'bg-[#E6B94F]/75 hover:bg-[#E6B94F]'
                      }`}
                      style={{ height: `${peakSalesDay.total > 0 ? data.total / peakSalesDay.total * 100 : 0}%` }}
                    ></div>
                  </div>
                  <span className="text-[10px] font-mono text-gray-400 mt-2.5 font-medium">{data.label}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-between items-center text-xs text-gray-400 font-sans mt-4 pt-4 border-t border-[#285044]/30">
            <span>{peakSalesDay.total > 0 ? peakSalesDay.label + " peak · " + rupees(peakSalesDay.total) : "No paid sales in this period"}</span>
            <span className="text-[#E6B94F] hover:underline cursor-pointer flex items-center gap-1" onClick={() => onNavigate('intelligence')}>
              View Intelligence <ArrowUpRight size={14} />
            </span>
          </div>
        </div>

        {/* AI Insights Panel (Col-span 5) */}
        <div id="ai_insights_panel" className="lg:col-span-5 flex flex-col gap-6">
          {/* AI Recommendation Card */}
          <div id="ai_recommendation_card" className="bg-[#1C160F] border border-[#3E2F1F] p-6 rounded-xl shadow-md flex-1 flex flex-col justify-between min-h-[180px]">
            <div className="flex justify-between items-start">
              <span className="text-[10px] font-mono font-bold text-[#E6B94F] uppercase tracking-widest flex items-center gap-1">
                <Sparkles size={12} className="text-[#E6B94F]" /> Restaurant Insights
              </span>
            </div>
            
            <div className="my-4">
              <h5 className="font-sans font-semibold text-white text-base tracking-tight">
                {insights[0]?.title ?? "No restaurant insights reported"}
              </h5>
              <p className="text-xs text-gray-300 leading-relaxed mt-2">
                {insights[0]?.description ?? "Forecasts will appear once there is a validated model for this restaurant."}
              </p>
            </div>

            <button 
              onClick={() => onNavigate('intelligence')}
              className="bg-[#E6B94F] hover:bg-[#C99B35] text-black text-xs font-mono font-bold py-2.5 px-4 rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-all w-full shadow-md"
            >
              <span>REVIEW INTELLIGENCE SUITE</span>
              <ArrowUpRight size={14} />
            </button>
          </div>

          <div id="dial_table_turn" className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md">
            <h4 className="font-sans font-bold text-white text-sm">Average Table Turn</h4>
            <p className="text-xs text-gray-400 mt-2">Visit timing data is unavailable.</p>
          </div>
        </div>
      </div>

      {/* Hourly Forecast & Staff Row */}
      <div id="hourly_staff_row" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div id="forecast_peak" className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-6">
          <h4 className="font-sans font-bold text-white text-sm tracking-tight">Daily Reservation Covers Forecast</h4>
          {forecastRestaurantId
            ? <CoversForecast key={forecastRestaurantId} restaurantId={forecastRestaurantId} />
            : <p className="text-xs text-gray-400 mt-2">Available to restaurant managers.</p>}
        </div>

        {/* Staff on Duty (Col-span 6) */}
        <div id="staff_on_duty" className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-6 flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center mb-5">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Staff on Duty ({activeStaff.length})</h4>
                <p className="text-xs text-gray-400 mt-1">Active team members managing floor and kitchen</p>
              </div>
              <span className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> ALL ON-DUTY
              </span>
            </div>

            <div className="divide-y divide-[#285044]/30 max-h-[180px] overflow-y-auto custom-scrollbar pr-1">
              {staff.map((member) => (
                <div key={member.id} className="py-2.5 flex items-center justify-between group">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#0D2821] overflow-hidden border border-[#285044]">
                      <img src={member.avatar} alt={member.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    </div>
                    <div>
                      <h5 className="text-xs font-sans font-semibold text-gray-200 group-hover:text-white transition-colors">
                        {member.name}
                      </h5>
                      <p className="text-[10px] font-mono text-gray-400">
                        {member.role} • <span className="text-gray-500">{member.section}</span>
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => onToggleStaffShift(member.id)}
                    className={`px-2 py-1 rounded text-[9px] font-mono font-bold cursor-pointer transition-colors ${
                      member.status === 'ON SHIFT'
                        ? 'bg-emerald-500/10 hover:bg-red-500/15 border border-emerald-500/20 text-emerald-400 hover:text-red-400 hover:border-red-500/25'
                        : 'bg-gray-500/10 hover:bg-emerald-500/15 border border-gray-500/20 text-gray-400 hover:text-emerald-400 hover:border-emerald-500/25'
                    }`}
                  >
                    {member.status}
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="pt-2"></div>
        </div>
      </div>
    </div>
  );
}
