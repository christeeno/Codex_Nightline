import React, { useState } from 'react';
import { SubmissionSummary, ViewState } from '../types';
import { Check, Download, Printer, Home } from 'lucide-react';

interface SuccessViewProps {
  setView: (view: ViewState) => void;
  fileName: string;
  submission: SubmissionSummary | null;
}

export default function SuccessView({ setView, fileName, submission }: SuccessViewProps) {
  const [downloaded, setDownloaded] = useState(false);

  const formattedTime = submission?.submittedAt
    ? new Date(submission.submittedAt).toLocaleString()
    : new Date().toLocaleString();

  const buildDocketText = () => {
    if (submission?.reportText) return submission.reportText;
    return [
      'PARA AI — VERIFIED ROAD SAFETY REPORT',
      `File: ${fileName}`,
      `Delivery Mode: ${submission?.deliveryMode ?? 'mock'}`,
      `Reference ID: ${submission?.trackingId ?? 'N/A'}`,
      `Timestamp: ${formattedTime}`,
      `Approved Incidents: ${submission?.incidentCount ?? 0}`,
      `Reward Credits: ${submission?.rewardCredits ?? 0} Cr`,
      '',
      submission?.governmentResponse ?? 'Prepared locally.',
    ].join('\n');
  };

  const handleDownload = () => {
    const content = buildDocketText();
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `PARA-AI-${submission?.trackingId || 'docket'}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 3000);
  };

  const isMock = submission?.deliveryMode !== 'government';

  return (
    <div className="min-h-screen bg-[#F0EEE9] brutal-grid pt-24 pb-16 px-4 md:px-10 flex items-center justify-center">
      <main className="w-full max-w-3xl border-2 border-[#0A0A0A] bg-[#FAF9F6] brutal-card-shadow brutal-reveal">
        <div className="px-6 py-4 bg-[#0A0A0A] text-[#F0EEE9] border-b-2 border-[#0A0A0A] flex items-center justify-between font-mono text-[11px] uppercase tracking-widest">
          <span className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 inline-block ${isMock ? 'bg-[#FF3D00]' : 'bg-[#0A7A3E]'}`} />
            {isMock ? 'Mock Docket Prepared' : 'Authority Delivery Confirmed'}
          </span>
          <span>{submission?.trackingId || 'LOCAL-RECEIPT'}</span>
        </div>

        <div className="p-6 md:p-10 space-y-8">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 bg-[#0A7A3E] text-white border-2 border-[#0A0A0A] flex items-center justify-center shrink-0">
              <Check size={28} strokeWidth={3} />
            </div>
            <div>
              <h1 className="font-display text-3xl md:text-4xl font-bold uppercase tracking-tight leading-none">
                {isMock ? 'Mock Report Ready' : 'Report Dispatched'}
              </h1>
              <p className="font-mono text-xs text-[#52524E] mt-2">
                {submission?.governmentResponse ||
                  'No external authority endpoint configured. Review and download the prepared docket below.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 border-2 border-[#0A0A0A] bg-[#F0EEE9] font-mono tnum">
            <div className="p-4 border-b sm:border-b-0 sm:border-r border-[#0A0A0A]">
              <span className="block text-[9px] uppercase text-[#52524E]">Timestamp</span>
              <span className="text-xs font-bold block mt-1">{formattedTime}</span>
            </div>
            <div className="p-4 border-b sm:border-b-0 sm:border-r border-[#0A0A0A]">
              <span className="block text-[9px] uppercase text-[#52524E]">Approved Incidents</span>
              <span className="text-2xl font-bold">{submission?.incidentCount ?? 0}</span>
            </div>
            <div className="p-4">
              <span className="block text-[9px] uppercase text-[#52524E]">Rewards Credited</span>
              <span className="text-2xl font-bold text-[#0A7A3E]">
                +{submission?.rewardCredits ?? 0} Cr
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#52524E]">
              Generated Docket Payload
            </span>
            <pre className="w-full max-h-64 overflow-y-auto whitespace-pre-wrap text-left text-xs leading-relaxed text-[#F0EEE9] bg-[#0A0A0A] border-2 border-[#0A0A0A] p-4 font-mono">
              {buildDocketText()}
            </pre>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => setView('CITIZEN_DASHBOARD')}
              className="brutal-btn flex items-center gap-2 px-6 py-3 bg-[#FF3D00] text-white border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              <Home size={15} />
              Open Ledger
            </button>
            <button
              onClick={handleDownload}
              className="brutal-btn flex items-center gap-2 px-6 py-3 bg-[#FAF9F6] text-[#0A0A0A] border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              <Download size={15} />
              {downloaded ? 'Saved Docket (.txt)' : 'Download Docket'}
            </button>
            <button
              onClick={() => window.print()}
              className="px-5 py-3 bg-[#FAF9F6] text-[#0A0A0A] border-2 border-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-[#F0EEE9] font-mono text-xs font-bold uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Printer size={15} />
              Print
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
