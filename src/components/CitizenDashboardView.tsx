import React from 'react';
import { DashboardStats, SystemStatus, ViewState } from '../types';
import { ArrowRight, Upload, Check, AlertTriangle } from 'lucide-react';

interface CitizenDashboardViewProps {
  setView: (view: ViewState) => void;
  stats: DashboardStats;
  systemStatus: SystemStatus | null;
  onOpenReport: (reportId: string) => void;
}

export default function CitizenDashboardView({
  setView,
  stats,
  systemStatus,
  onOpenReport,
}: CitizenDashboardViewProps) {
  const totalReviewed = stats.verified + stats.rejected;
  const verifyRate = totalReviewed > 0 ? ((stats.verified / totalReviewed) * 100).toFixed(1) : '--';

  return (
    <div className="flex-1 overflow-y-auto h-screen bg-[#F0EEE9] text-[#0A0A0A]">
      {/* Header strip */}
      <header className="px-6 md:px-10 py-6 border-b-2 border-[#0A0A0A] bg-[#FAF9F6] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#FF3D00]">
            04 // SQLite Persistence Ledger
          </span>
          <h1 className="font-display text-3xl md:text-5xl font-bold uppercase tracking-tight mt-1">
            Civic Safety Ledger
          </h1>
        </div>

        <button
          onClick={() => setView('UPLOAD')}
          className="brutal-btn flex items-center justify-center gap-2 px-6 py-3 bg-[#FF3D00] text-white border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase tracking-widest cursor-pointer"
        >
          <Upload size={15} strokeWidth={2.5} />
          Ingest New Clip
        </button>
      </header>

      <div className="p-6 md:p-10 space-y-8 max-w-6xl">
        {/* Real SQLite KPI grid */}
        <section className="grid grid-cols-2 lg:grid-cols-5 border-2 border-[#0A0A0A] bg-[#FAF9F6] font-mono tnum">
          {[
            { label: 'Submitted', value: stats.submitted, accent: false },
            { label: 'Approved', value: stats.verified, accent: false },
            { label: 'Pending', value: stats.pending, accent: stats.pending > 0 },
            { label: 'Rejected', value: stats.rejected, accent: false },
            { label: 'Rewards Cr', value: stats.rewards.toLocaleString(), accent: true },
          ].map((kpi, idx) => (
            <div
              key={kpi.label}
              className={`p-5 ${idx < 4 ? 'border-b lg:border-b-0 border-r border-[#0A0A0A]' : ''} ${
                idx === 4 ? 'col-span-2 lg:col-span-1 bg-[#0A0A0A] text-[#F0EEE9]' : ''
              }`}
            >
              <div className={`text-[10px] font-bold uppercase tracking-widest ${idx === 4 ? 'text-[#F0EEE9]/60' : 'text-[#52524E]'}`}>
                {kpi.label}
              </div>
              <div className={`font-display text-3xl md:text-4xl font-bold mt-2 ${kpi.accent && idx !== 4 ? 'text-[#FF3D00]' : idx === 4 ? 'text-[#FF3D00]' : ''}`}>
                {kpi.value}
              </div>
            </div>
          ))}
        </section>

        {/* Honest summary strip */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="border-2 border-[#0A0A0A] bg-[#FAF9F6] p-5 space-y-3">
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#52524E]">
              Reviewer Acceptance Rate
            </div>
            <div className="font-display text-4xl font-bold tnum">
              {verifyRate}
              {verifyRate !== '--' && <span className="text-xl text-[#52524E]">%</span>}
            </div>
            <p className="font-mono text-[11px] text-[#52524E]">
              Computed from SQLite: {stats.verified} approved / {totalReviewed} total reviewed.
            </p>
          </div>

          <div className="border-2 border-[#0A0A0A] bg-[#FAF9F6] p-5 space-y-3">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-widest text-[#52524E]">
              <span>Route Risk Index</span>
              <span className="border border-[#0A0A0A] px-1.5 py-0.5 text-[9px] text-[#0A0A0A]">DEMO</span>
            </div>
            <div className="font-display text-4xl font-bold tnum">{stats.riskIndex}</div>
            <div className="h-3 border border-[#0A0A0A] bg-[#F0EEE9]">
              <div className="h-full bg-[#FF3D00]" style={{ width: `${Math.min(100, stats.riskIndex)}%` }} />
            </div>
          </div>

          <div className="border-2 border-[#0A0A0A] bg-[#FAF9F6] p-5 space-y-3">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-widest text-[#52524E]">
              <span>Compute Readiness</span>
              <span className={systemStatus?.device.cuda_available ? 'text-[#0A7A3E]' : 'text-[#FF3D00]'}>
                {systemStatus?.device.cuda_available ? 'GPU' : 'CPU'}
              </span>
            </div>
            <div className="space-y-1.5 font-mono text-[11px]">
              <div className="flex items-center gap-2">
                {systemStatus?.helmet_weights_ready ? (
                  <Check size={13} className="text-[#0A7A3E]" strokeWidth={3} />
                ) : (
                  <AlertTriangle size={13} className="text-[#FF3D00]" />
                )}
                <span>Helmet Weights: {systemStatus?.helmet_weights_ready ? 'Ready' : 'Missing'}</span>
              </div>
              <div className="flex items-center gap-2">
                {systemStatus?.pothole_weights_ready ? (
                  <Check size={13} className="text-[#0A7A3E]" strokeWidth={3} />
                ) : (
                  <AlertTriangle size={13} className="text-[#FF3D00]" />
                )}
                <span>Pothole Weights: {systemStatus?.pothole_weights_ready ? 'Cached' : 'Remote/Missing'}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Real Recent Activity Table from /dashboard */}
        <section className="border-2 border-[#0A0A0A] bg-[#FAF9F6]">
          <div className="px-5 py-3.5 border-b-2 border-[#0A0A0A] bg-[#0A0A0A] text-[#F0EEE9] flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-widest">
            <span>Recent Reports (SQLite)</span>
            <button
              onClick={() => setView('CONSOLE')}
              className="text-[#FF3D00] hover:underline flex items-center gap-1 cursor-pointer"
            >
              Verify Queue <ArrowRight size={13} />
            </button>
          </div>

          {stats.recentActivity.length === 0 ? (
            <div className="p-10 text-center font-mono text-xs text-[#52524E]">
              No dashcam reports uploaded yet. Click “Ingest New Clip” to run your first analysis.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tnum">
                <thead className="border-b-2 border-[#0A0A0A] bg-[#F0EEE9] text-[10px] uppercase tracking-wider text-[#52524E]">
                  <tr>
                    <th className="px-5 py-3">Report ID</th>
                    <th className="px-5 py-3">Filename</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Mode</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0A0A0A]/25">
                  {stats.recentActivity.map(item => (
                    <tr key={item.id} className="hover:bg-[#F0EEE9]">
                      <td className="px-5 py-3 font-bold">{item.id.slice(0, 8).toUpperCase()}</td>
                      <td className="px-5 py-3 max-w-[260px] truncate">{item.filename}</td>
                      <td className="px-5 py-3">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${
                            item.status === 'SUBMITTED'
                              ? 'bg-[#0A7A3E] text-white border-[#0A7A3E]'
                              : item.status === 'FAILED'
                              ? 'bg-[#FF3D00] text-white border-[#FF3D00]'
                              : 'border-[#0A0A0A] text-[#0A0A0A]'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 uppercase text-[#52524E]">{item.inferenceMode || '--'}</td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => onOpenReport(item.id)}
                          className="underline font-bold hover:text-[#FF3D00] cursor-pointer uppercase text-[10px]"
                        >
                          Inspect →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
