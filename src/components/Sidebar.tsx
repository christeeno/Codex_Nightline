import React, { useState } from 'react';
import { SystemStatus, ViewState } from '../types';
import {
  LayoutGrid,
  Upload,
  ScanEye,
  Home,
  AlertTriangle,
  Menu,
  X,
} from 'lucide-react';

interface SidebarProps {
  currentView: ViewState;
  setView: (view: ViewState) => void;
  systemStatus: SystemStatus | null;
  onEmergencyTrigger?: () => void;
}

export default function Sidebar({ currentView, setView, systemStatus, onEmergencyTrigger }: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ id: ViewState; index: string; label: string; icon: React.ReactNode }> = [
    { id: 'CITIZEN_DASHBOARD', index: '01', label: 'Ledger', icon: <LayoutGrid size={15} strokeWidth={2.2} /> },
    { id: 'UPLOAD', index: '02', label: 'Ingest Video', icon: <Upload size={15} strokeWidth={2.2} /> },
    { id: 'CONSOLE', index: '03', label: 'Verify Queue', icon: <ScanEye size={15} strokeWidth={2.2} /> },
    { id: 'LANDING', index: '04', label: 'Index', icon: <Home size={15} strokeWidth={2.2} /> },
  ];

  const handleNav = (view: ViewState) => {
    setView(view);
    setMobileOpen(false);
  };

  const weightsReady =
    (systemStatus?.helmet_weights_ready ? 1 : 0) + (systemStatus?.pothole_weights_ready ? 1 : 0);

  const railContent = (
    <div className="flex flex-col h-full bg-[#0A0A0A] text-[#F0EEE9] border-r-2 border-[#0A0A0A]">
      <div className="p-5 border-b border-[#F0EEE9]/20 flex items-center justify-between">
        <button
          onClick={() => handleNav('LANDING')}
          className="flex items-center gap-2.5 cursor-pointer text-left"
        >
          <span className="w-3.5 h-3.5 bg-[#FF3D00] inline-block" />
          <span className="font-display text-xl font-bold uppercase tracking-tight">
            PARA<span className="text-[#FF3D00]">/</span>AI
          </span>
        </button>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 border border-[#F0EEE9]/30 cursor-pointer"
          aria-label="Close navigation"
        >
          <X size={16} />
        </button>
      </div>

      <div className="px-5 py-3 border-b border-[#F0EEE9]/20 font-mono text-[10px] uppercase tracking-widest text-[#F0EEE9]/65 space-y-1 tnum">
        <div className="flex items-center justify-between">
          <span>Device</span>
          <span className={systemStatus?.device.cuda_available ? 'text-[#4ade80]' : 'text-[#FF3D00]'}>
            {systemStatus ? systemStatus.device.resolved.toUpperCase() : '...'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Weights</span>
          <span className={weightsReady === 2 ? 'text-[#4ade80]' : 'text-[#FF3D00]'}>
            {systemStatus ? `${weightsReady}/2 LOCAL` : '...'}
          </span>
        </div>
      </div>

      <nav className="flex-1 py-2" aria-label="Workspace">
        {navItems.map(item => {
          const active = currentView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center gap-3 px-5 py-3.5 border-b border-[#F0EEE9]/10 font-mono text-xs uppercase tracking-wider text-left cursor-pointer transition-colors ${
                active
                  ? 'bg-[#FF3D00] text-white font-bold'
                  : 'text-[#F0EEE9]/80 hover:bg-[#1C1C1C] hover:text-white'
              }`}
            >
              <span className={`text-[10px] tnum ${active ? 'text-white' : 'text-[#F0EEE9]/45'}`}>
                {item.index}
              </span>
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#F0EEE9]/20 space-y-3">
        <button
          onClick={onEmergencyTrigger}
          className="w-full py-2.5 px-3 border-2 border-[#FF3D00] text-[#FF3D00] hover:bg-[#FF3D00] hover:text-white font-mono text-[10px] font-bold uppercase tracking-widest flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <AlertTriangle size={13} strokeWidth={2.5} />
          SOS (Demo Only)
        </button>
        <p className="font-mono text-[9px] uppercase tracking-wider text-[#F0EEE9]/40 leading-relaxed">
          Human-in-the-loop review required before dispatch.
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile drawer trigger */}
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed bottom-4 left-4 z-50 brutal-btn bg-[#0A0A0A] text-[#F0EEE9] border-2 border-[#FF3D00] p-3 cursor-pointer"
        aria-label="Open navigation"
      >
        <Menu size={18} />
      </button>

      {/* Desktop rail */}
      <aside className="hidden lg:block w-60 shrink-0 h-screen">{railContent}</aside>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-64 h-full">{railContent}</div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}
    </>
  );
}
