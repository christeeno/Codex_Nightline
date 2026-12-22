import React from 'react';
import { SystemStatus, ViewState } from '../types';
import { Upload, ArrowUpRight } from 'lucide-react';

interface HeaderProps {
  currentView: ViewState;
  setView: (view: ViewState) => void;
  systemStatus: SystemStatus | null;
  statusOffline?: boolean;
}

export default function Header({ currentView, setView, systemStatus, statusOffline = false }: HeaderProps) {
  const deviceLabel = systemStatus
    ? systemStatus.device.cuda_available
      ? `CUDA // ${systemStatus.device.vram_total_mb ? `${Math.round(systemStatus.device.vram_total_mb / 1024)}GB` : 'GPU'}`
      : 'CPU FALLBACK'
    : statusOffline
    ? 'API OFFLINE'
    : 'PROBING...';

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-[#F0EEE9] border-b-2 border-[#0A0A0A]">
      <div className="h-16 px-4 md:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6 md:gap-10 min-w-0">
          <button
            onClick={() => setView('LANDING')}
            className="flex items-center gap-2.5 text-left cursor-pointer group shrink-0"
          >
            <span className="w-4 h-4 bg-[#FF3D00] border-2 border-[#0A0A0A] inline-block transition-transform group-hover:rotate-45" />
            <span className="font-display text-xl md:text-2xl font-bold tracking-tight text-[#0A0A0A] uppercase">
              PARA<span className="text-[#FF3D00]">/</span>AI
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider" aria-label="Primary">
            {[
              { id: 'LANDING' as ViewState, label: '01 Index' },
              { id: 'UPLOAD' as ViewState, label: '02 Ingest' },
              { id: 'CONSOLE' as ViewState, label: '03 Verify' },
              { id: 'CITIZEN_DASHBOARD' as ViewState, label: '04 Ledger' },
            ].map(item => (
              <button
                key={item.id}
                onClick={() => setView(item.id)}
                className={`px-3 py-2 border border-transparent cursor-pointer transition-colors ${
                  currentView === item.id
                    ? 'bg-[#0A0A0A] text-[#F0EEE9] border-[#0A0A0A]'
                    : 'text-[#0A0A0A] hover:border-[#0A0A0A] hover:bg-[#FAF9F6]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div
            className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 border-2 border-[#0A0A0A] bg-[#FAF9F6] font-mono text-[10px] font-bold uppercase tracking-wider tnum"
            title={systemStatus?.device.gpu_name || 'Backend execution device'}
          >
            <span
              className={`w-2 h-2 inline-block ${
                systemStatus?.device.cuda_available ? 'bg-[#0A7A3E] brutal-blink' : 'bg-[#FF3D00]'
              }`}
            />
            <span>{deviceLabel}</span>
          </div>

          <button
            onClick={() => setView('UPLOAD')}
            className="brutal-btn flex items-center gap-2 px-4 py-2 bg-[#FF3D00] text-white border-2 border-[#0A0A0A] font-mono text-[11px] font-bold uppercase tracking-wider cursor-pointer"
          >
            <Upload size={14} strokeWidth={2.5} />
            <span className="hidden sm:inline">Upload Footage</span>
            <ArrowUpRight size={14} strokeWidth={2.5} className="sm:hidden" />
          </button>
        </div>
      </div>
    </header>
  );
}
