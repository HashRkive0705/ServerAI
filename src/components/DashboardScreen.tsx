import {
  Sparkles,
  TrendingUp,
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

interface DashboardScreenProps {
  reservations?: Reservation[];
  orders: Order[];
  staff: Staff[];
  inventory: InventoryItem[];
  insights: AIInsight[];
  onNavigate: (tab: string) => void;
  onToggleStaffShift: (staffId: string) => void;
  onSimulateRush: () => void;
  isSimulating: boolean;
  attendance: StaffAttendance[];
}

export default function DashboardScreen({
  orders,
  staff,
  inventory,
  insights,
   reservations=[],
  onNavigate,
  onToggleStaffShift,
  onSimulateRush,
  isSimulating
}: DashboardScreenProps) {
  // Compute metrics
  const totalRevenue = orders
  .filter(o => o.paymentStatus === 'Paid')
  .reduce(
    (sum, o) => sum + Number(o.total || 0),
    0
  )

  const activeOrdersCount = orders.filter(o => o.status !== 'Served').length;
  const upcomingReservationsCount =
  reservations.filter(
    r => r.status !== 'Cancelled'
  ).length;
  const occupiedTablesCount = orders.filter(o => o.status !== 'Served').length + 4; // simulated
  const totalTables = 14;

  const lowStockItems = inventory.filter(i => i.status === 'Critical' || i.status === 'Low Stock' || i.status === 'Out of Stock');
  const criticalCount = inventory.filter(i => i.status === 'Critical' || i.status === 'Out of Stock').length;

  const activeStaff = staff.filter(s => s.status === 'ON SHIFT');

  // Weekly bar height factors
  const weeklyData = [
    { day: 'Mon', revenue: '₹42K', pct: 45 },
    { day: 'Tue', revenue: '₹55K', pct: 58 },
    { day: 'Wed', revenue: '₹78K', pct: 75 },
    { day: 'Thu', revenue: '₹92K', pct: 88 },
    { day: 'Fri', revenue: '₹125K', pct: 100 },
    { day: 'Sat', revenue: '₹118K', pct: 94 },
    { day: 'Sun', revenue: '₹84K', pct: 80 }
  ];

  // Peak Hours data
  const peakData = [
    { hour: '5 PM', pct: 20 },
    { hour: '6 PM', pct: 45 },
    { hour: '7 PM', pct: 85 },
    { hour: '8 PM', pct: 100, isPeak: true },
    { hour: '9 PM', pct: 75 },
    { hour: '10 PM', pct: 40 },
    { hour: '11 PM', pct: 15 }
  ];

  return (
    <div id="dashboard_screen" className="space-y-8 animate-fade-in p-4 sm:p-6 md:p-8 selection:bg-[#E6B94F] selection:text-black">
      {/* Welcome Banner */}
      <div id="dashboard_banner" className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="font-sans text-2xl font-bold text-white tracking-tight">
            Good evening, Julian.
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Here's what's happening at <span className="text-[#E6B94F] font-medium">The Golden Clove</span> tonight.
          </p>
        </div>

        {/* Quick Simulator Tool */}
        <button
          onClick={onSimulateRush}
          className={`px-4 py-2 rounded-lg text-xs font-mono font-bold flex items-center gap-2 border transition-all cursor-pointer ${
            isSimulating 
              ? 'bg-[#E6B94F] text-black border-[#E6B94F] animate-pulse' 
              : 'bg-[#16382E] text-white border-[#285044] hover:border-[#E6B94F]/50'
          }`}
        >
          <Sparkles size={14} className={isSimulating ? 'animate-spin' : ''} />
          <span>{isSimulating ? 'SIMULATING RUSH...' : 'SIMULATE FRIDAY RUSH'}</span>
        </button>
      </div>

      {/* KPI Metrics Row */}
      <div id="dashboard_metrics_row" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Metric 1: Today's Revenue */}
        <div id="metric_revenue" className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md flex flex-col justify-between h-36">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider">Today's Revenue</span>
            <span className="text-emerald-500 bg-emerald-500/10 text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border border-emerald-500/20 flex items-center gap-0.5">
              <TrendingUp size={10} /> +12%
            </span>
          </div>
          <div className="mt-4">
            <h3 className="text-2xl font-bold font-sans text-white">₹{totalRevenue.toLocaleString()}</h3>
            <p className="text-[10px] font-mono text-gray-500 mt-1 uppercase tracking-tight">Est. gross earnings</p>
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
            <h3 className="text-3xl font-extrabold font-sans text-white">{activeOrdersCount}</h3>
            <p className="text-[10px] font-mono text-gray-500 mt-1 uppercase tracking-tight">Being prepped in kitchen</p>
          </div>
        </div>

        {/* Metric 3: Occupied Tables */}
        <div id="metric_tables" className="bg-[#123127]/90 border border-[#285044]/80 p-5 rounded-xl shadow-md flex flex-col justify-between h-36">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider">Occupied Tables</span>
            <span className="text-gray-400 font-mono text-xs font-semibold">{occupiedTablesCount} / {totalTables}</span>
          </div>
          <div className="mt-4">
            <div className="flex items-baseline gap-1">
              <h3 className="text-2xl font-bold font-sans text-white">
                {Math.round((occupiedTablesCount / totalTables) * 100)}%
              </h3>
              <span className="text-xs text-gray-400 font-sans">capacity</span>
            </div>
            {/* Visual Progress Bar */}
            <div className="w-full bg-[#285044] h-2 rounded-full mt-2.5 overflow-hidden">
              <div 
                className="bg-[#E6B94F] h-full rounded-full transition-all duration-500" 
                style={{ width: `${(occupiedTablesCount / totalTables) * 100}%` }}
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
                <p className="text-xs text-gray-400 mt-1">Daily gross revenue comparison across the week</p>
              </div>
              <span className="text-gray-500 hover:text-white cursor-pointer"><HelpCircle size={14} /></span>
            </div>

            {/* Custom SVG/CSS Bar Chart */}
            <div className="mt-8 flex items-end justify-between h-48 px-2 border-b border-[#285044]/60 pb-2">
              {weeklyData.map((data, idx) => (
                <div key={idx} className="flex flex-col items-center flex-1 group">
                  {/* Tooltip on hover */}
                  <div className="opacity-0 group-hover:opacity-100 absolute -translate-y-12 bg-gray-950 text-white text-[10px] font-mono py-1 px-1.5 rounded pointer-events-none transition-opacity duration-200 border border-[#285044] shadow-lg">
                    {data.revenue}
                  </div>
                  {/* The bar */}
                  <div className="w-8 relative bg-[#0D2821] hover:bg-[#285044] rounded-t-md overflow-hidden h-40 flex items-end">
                    <div 
                      className={`w-full rounded-t-md transition-all duration-700 ${
                        data.day === 'Fri' ? 'bg-[#E6B94F] shadow-lg shadow-[#E6B94F]/10' : 'bg-[#E6B94F]/75 hover:bg-[#E6B94F]'
                      }`}
                      style={{ height: `${data.pct}%` }}
                    ></div>
                  </div>
                  <span className="text-[10px] font-mono text-gray-400 mt-2.5 font-medium">{data.day}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-between items-center text-xs text-gray-400 font-sans mt-4 pt-4 border-t border-[#285044]/30">
            <span>Peak Day: <strong className="text-white">Friday (₹1.25L)</strong></span>
            <span className="text-[#E6B94F] hover:underline cursor-pointer flex items-center gap-1" onClick={() => onNavigate('intelligence')}>
              View Detailed Forecasting <ArrowUpRight size={14} />
            </span>
          </div>
        </div>

        {/* AI Insights Panel (Col-span 5) */}
        <div id="ai_insights_panel" className="lg:col-span-5 flex flex-col gap-6">
          {/* AI Recommendation Card */}
          <div id="ai_recommendation_card" className="bg-[#1C160F] border border-[#3E2F1F] p-6 rounded-xl shadow-md flex-1 flex flex-col justify-between min-h-[180px]">
            <div className="flex justify-between items-start">
              <span className="text-[10px] font-mono font-bold text-[#E6B94F] uppercase tracking-widest flex items-center gap-1">
                <Sparkles size={12} className="text-[#E6B94F] animate-pulse" /> AI Neural Insights
              </span>
              <span className="text-[10px] font-mono text-amber-500 font-semibold uppercase">Predictive model active</span>
            </div>
            
            <div className="my-4">
              <h5 className="font-sans font-semibold text-white text-base tracking-tight">
                {isSimulating ? 'Friday evening surge mode!' : 'Expect 15% more traffic tonight.'}
              </h5>
              <p className="text-xs text-gray-300 leading-relaxed mt-2">
                {isSimulating 
                  ? 'High demand predicted for Chef Rossi’s signature Hyderabadi Chicken Biryani. Ensure double basmati rice stock and prep-phase multiplier is active.'
                  : 'Suggest pre-prepping the Signature Chicken Biryani. Highly correlated with historical post-conferencing Friday trends.'}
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

          {/* Average Table Turn Dial Card */}
          <div id="dial_table_turn" className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md flex items-center justify-between h-[150px]">
            <div>
              <span className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider block">Average Table Turn</span>
              <h4 className="text-2xl font-bold font-sans text-white mt-1.5">54 minutes</h4>
              <p className="text-[10px] font-mono text-emerald-400 mt-1 uppercase tracking-tight flex items-center gap-0.5">
                <TrendingUp size={10} /> 8% faster than last week
              </p>
            </div>
            {/* Simple Circular Ring Gauge */}
            <div className="relative w-18 h-18 flex items-center justify-center select-none">
              <svg className="w-full h-full transform -rotate-90">
                <circle cx="36" cy="36" r="30" stroke="#285044" strokeWidth="4.5" fill="transparent" />
                <circle 
                  cx="36" 
                  cy="36" 
                  r="30" 
                  stroke="#E6B94F" 
                  strokeWidth="4.5" 
                  fill="transparent" 
                  strokeDasharray="188.4"
                  strokeDashoffset={37.6}
                  strokeLinecap="round"
                />
              </svg>
              <span className="absolute font-mono text-xs font-bold text-white">80%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Hourly Forecast & Staff Row */}
      <div id="hourly_staff_row" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Peak Hours Forecast (Col-span 6) */}
        <div id="forecast_peak" className="bg-[#123127]/90 border border-[#285044]/80 p-6 rounded-xl shadow-md lg:col-span-6 flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-start mb-6">
              <div>
                <h4 className="font-sans font-bold text-white text-sm tracking-tight">Peak Hours Forecast</h4>
                <p className="text-xs text-gray-400 mt-1">Estimated customer volumes per hourly slot</p>
              </div>
              <span className="text-[10px] font-mono bg-amber-500/10 border border-amber-500/20 text-amber-500 py-0.5 px-2 rounded font-bold uppercase">
                8 PM Peak
              </span>
            </div>

            <div className="flex items-end justify-between h-40 pt-4 border-b border-[#285044]/40 pb-2">
              {peakData.map((data, idx) => (
                <div key={idx} className="flex flex-col items-center flex-1 group">
                  <div className="w-5 relative bg-[#183B31] rounded-t-sm h-32 flex items-end">
                    <div 
                      className={`w-full rounded-t-sm transition-all duration-500 ${
                        data.isPeak 
                          ? 'bg-[#E6B94F] shadow-md shadow-[#E6B94F]/10' 
                          : 'bg-[#E6B94F]/50 hover:bg-[#E6B94F]'
                      }`}
                      style={{ height: `${data.pct}%` }}
                    ></div>
                  </div>
                  <span className={`text-[9px] font-mono mt-2.5 font-semibold ${data.isPeak ? 'text-[#E6B94F]' : 'text-gray-400'}`}>
                    {data.hour}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-[10px] font-mono text-gray-500 uppercase mt-4">
            * Optimized seating algorithms will auto-deploy at 7:30 PM
          </p>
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
