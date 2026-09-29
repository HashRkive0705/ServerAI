import { User, ArrowRight } from 'lucide-react';
import { PortalType } from '../../types';

interface PortalActionsProps {
  onOpenPortal: (type: PortalType) => void;
}

export function PortalActions({
  onOpenPortal,
}: PortalActionsProps) {
  return (
    <nav
      aria-label="Portal Entry Options"
      className="relative z-20 mt-6 sm:mt-9 flex flex-row flex-wrap items-center justify-center gap-2.5 sm:gap-5 w-full max-w-sm sm:max-w-none px-2"
    >
      <button
        type="button"
        onClick={() => onOpenPortal('staff')}
        className="group flex-1 sm:flex-initial min-w-[130px] min-h-[44px] flex items-center justify-center gap-2 px-5 sm:px-8 py-3 sm:py-3.5 rounded-full bg-brand-cream text-brand-darkest hover:bg-white text-xs sm:text-sm font-medium tracking-wide shadow-lg transition-all duration-300 hover:scale-[1.02] active:scale-95 cursor-pointer"
      >
        <User className="w-4 h-4 shrink-0" />

        <span className="whitespace-nowrap">
          Staff Portal
        </span>

        <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-300 group-hover:translate-x-1" />
      </button>

      <button
        type="button"
        onClick={() => onOpenPortal('guest')}
        className="group flex-1 sm:flex-initial min-w-[130px] min-h-[44px] flex items-center justify-center gap-2 px-5 sm:px-8 py-3 sm:py-3.5 rounded-full bg-transparent text-brand-cream border border-brand-cream/40 hover:border-brand-cream hover:bg-white/5 text-xs sm:text-sm font-medium tracking-wide backdrop-blur-sm transition-all duration-300 hover:scale-[1.02] active:scale-95 cursor-pointer"
      >
        <User className="w-4 h-4 shrink-0" />

        <span className="whitespace-nowrap">
          Guest Portal
        </span>

        <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-300 group-hover:translate-x-1" />
      </button>
    </nav>
  );
}