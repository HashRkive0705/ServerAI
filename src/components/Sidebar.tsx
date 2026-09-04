import { 
  LayoutDashboard, 
  ShoppingBag, 
  CalendarDays, 
  UtensilsCrossed, 
  ChefHat, 
  BookOpen, 
  PackageOpen, 
  Users, 
  BrainCircuit, 
  LogOut, 
  Plus, 
  Bell
} from 'lucide-react';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
  pendingOrdersCount: number;
  lowStockCount: number;
}

export default function Sidebar({ 
  activeTab, 
  setActiveTab, 
  onLogout, 
  pendingOrdersCount, 
  lowStockCount 
}: SidebarProps) {
  
  const menuGroups = [
    {
      title: 'Core Operations',
      items: [
        { id: 'dashboard', name: 'Dashboard', icon: LayoutDashboard },
        { id: 'orders', name: 'POS & Orders', icon: ShoppingBag, badge: pendingOrdersCount > 0 ? pendingOrdersCount : undefined, badgeColor: 'bg-amber-500 text-black' },
        { id: 'tables', name: 'Waitlist & Tables', icon: UtensilsCrossed },
        { id: 'kitchen', name: 'Kitchen Display', icon: ChefHat },
        { id: 'reservations', name: 'Reservations', icon: CalendarDays },
      ]
    },
    {
      title: 'Management',
      items: [
        { id: 'menu', name: 'Menu Editor', icon: BookOpen },
        { id: 'inventory', name: 'Inventory OS', icon: PackageOpen, badge: lowStockCount > 0 ? lowStockCount : undefined, badgeColor: 'bg-red-500 text-white animate-pulse' },
        { id: 'guests', name: 'Guest Relations', icon: Users },
        { id: 'intelligence', name: 'Intelligence Suite', icon: BrainCircuit, premium: true },
      ]
    }
  ];

  return (
    <aside id="app_sidebar" className="w-16 lg:w-64 bg-[#0B0F19] border-r border-[#202E45]/80 flex flex-col justify-between h-screen sticky top-0 shrink-0 select-none z-30 transition-all duration-300">
      {/* Brand Header */}
      <div className="p-4 lg:p-6 border-b border-[#202E45]/40 flex items-center justify-center lg:justify-start">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#E2B659] to-[#b38627] flex items-center justify-center font-mono font-black text-[#0B0F19] text-xl shadow-lg shadow-[#E2B659]/10 shrink-0">
            S
          </div>
          <div className="hidden lg:block">
            <div className="flex items-center gap-1.5">
              <h1 className="font-sans font-extrabold text-white text-base tracking-tight leading-none">ServeAI</h1>
              <span className="px-1 py-0.5 bg-[#E2B659]/10 text-[#E2B659] font-mono text-[8px] font-bold uppercase rounded border border-[#E2B659]/20">OS</span>
            </div>
            <p className="text-[10px] font-mono text-gray-400 uppercase tracking-widest mt-1">THE GOLDEN CLOVE</p>
          </div>
        </div>
      </div>

      {/* Navigation Groups */}
      <div className="flex-1 overflow-y-auto px-2 lg:px-4 py-6 space-y-7 custom-scrollbar">
        {menuGroups.map((group, gIdx) => (
          <div key={gIdx} className="space-y-2">
            <span className="px-3 text-[10px] font-mono font-semibold text-gray-500 uppercase tracking-widest block hidden lg:block">
              {group.title}
            </span>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-center lg:justify-between px-3 py-2.5 rounded-lg text-sm transition-all duration-200 group cursor-pointer ${
                      isActive 
                        ? 'bg-[#152035] text-white font-medium border-l-2 border-[#E2B659]' 
                        : 'text-gray-400 hover:text-white hover:bg-[#111827]/60'
                    }`}
                    title={item.name}
                  >
                    <div className="flex items-center gap-3">
                      <Icon size={18} className={`transition-transform duration-200 group-hover:scale-105 shrink-0 ${isActive ? 'text-[#E2B659]' : 'text-gray-400 group-hover:text-white'}`} />
                      <span className="font-sans text-sm tracking-tight hidden lg:block">{item.name}</span>
                      {item.premium && (
                        <span className="text-[8px] font-mono px-1 py-0.2 bg-[#E2B659]/10 text-[#E2B659] border border-[#E2B659]/20 rounded uppercase hidden lg:block">AI</span>
                      )}
                    </div>
                    {item.badge && (
                      <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full ${item.badgeColor} hidden lg:block`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Bottom Actions */}
      <div className="p-3 lg:p-4 border-t border-[#202E45]/40 space-y-3 bg-[#080B12]/80">
        <button
          onClick={() => setActiveTab('orders-new')}
          className="w-full bg-[#E2B659] hover:bg-[#c99a3c] text-black font-semibold text-xs font-mono py-2.5 px-3 rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md shadow-[#E2B659]/5 hover:shadow-lg hover:shadow-[#E2B659]/10"
          title="New Order"
        >
          <Plus size={14} strokeWidth={3} className="shrink-0" />
          <span className="hidden lg:block">NEW ORDER (POS)</span>
        </button>

        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center lg:justify-start gap-3 px-3 py-2.5 rounded-lg text-xs font-mono text-gray-400 hover:text-red-400 hover:bg-red-950/20 transition-all cursor-pointer group"
          title="Sign Out"
        >
          <LogOut size={14} className="text-gray-400 group-hover:text-red-400 transition-colors shrink-0" />
          <span className="hidden lg:block">SIGN OUT</span>
        </button>
      </div>
    </aside>
  );
}
