import { Search, Bell, Sparkles, User, HelpCircle, ChevronDown } from 'lucide-react';

interface HeaderProps {
  userName: string;
  userRole: string;
  onSearch: (query: string) => void;
  onToggleAiPanel?: () => void;
  isAiPanelOpen: boolean;
}

export default function Header({ 
  userName, 
  userRole, 
  onSearch, 
  onToggleAiPanel,
  isAiPanelOpen
}: HeaderProps) {
  return (
    <header id="app_header" className="h-20 bg-[#0A211B] border-b border-[#285044]/40 px-4 md:px-8 flex items-center justify-between sticky top-0 z-20 select-none backdrop-blur-md bg-opacity-95">
      {/* Search Bar */}
      <div id="header_search" className="w-36 sm:w-64 md:w-80 lg:w-96 relative">
        <span className="absolute left-3 top-3.5 text-gray-500">
          <Search size={16} />
        </span>
        <input
          type="text"
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search..."
          className="w-full bg-[#123127] border border-[#285044]/80 rounded-lg py-2 px-10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#E6B94F] transition-colors font-sans"
        />
      </div>

      {/* Action Controls */}
      <div id="header_actions" className="flex items-center gap-5">
        {/* Help */}
        <button className="text-gray-400 hover:text-white transition-colors cursor-pointer hidden sm:block">
          <HelpCircle size={18} />
        </button>

        {/* AI Copilot Sparkles button */}
        {onToggleAiPanel && <button
          onClick={onToggleAiPanel}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer relative group ${
            isAiPanelOpen 
              ? 'bg-[#E6B94F] text-[#0A211B] border-[#E6B94F]' 
              : 'bg-[#E6B94F]/10 text-[#E6B94F] border-[#E6B94F]/30 hover:bg-[#E6B94F]/20'
          }`}
          title="Toggle ServeAI Assistant"
        >
          <Sparkles size={14} className={isAiPanelOpen ? 'animate-spin-slow' : 'animate-pulse'} />
          <span>SERVEAI COPILOT</span>
          <span className="absolute -top-1.5 -right-1.5 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
          </span>
        </button>}

        {/* Notifications */}
        <div className="relative group">
          <button className="text-gray-400 hover:text-white transition-colors cursor-pointer p-1 rounded-lg hover:bg-[#123127] border border-transparent hover:border-[#285044]/50">
            <Bell size={18} />
            <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full"></span>
          </button>
        </div>

        {/* Divider */}
        <div className="w-px h-8 bg-[#285044]/80"></div>

        {/* Profile Card */}
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#285044] to-[#123127] border border-[#285044] flex items-center justify-center overflow-hidden">
            <img 
              src="https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=150" 
              alt="Julian V."
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="text-left hidden md:block">
            <div className="flex items-center gap-1">
              <span className="font-sans font-semibold text-xs text-white leading-none block">{userName}</span>
              <ChevronDown size={12} className="text-gray-500" />
            </div>
            <span className="text-[9px] font-mono font-bold text-[#E6B94F] tracking-wider uppercase mt-1 block">
              {userRole}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
