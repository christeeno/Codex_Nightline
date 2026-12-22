import React, { useState } from 'react';
import { SystemStatus, ViewState } from '../types';
import RoadScanner3D from './RoadScanner3D';
import {
  ArrowRight,
  Upload,
  Check,
  Scan,
  ShieldAlert,
  Construction,
  FileText,
} from 'lucide-react';

interface LandingViewProps {
  setView: (view: ViewState) => void;
  systemStatus: SystemStatus | null;
}

const DEMO_STAGES = [
  {
    id: 'RAW',
    step: '01',
    label: 'Raw Stream',
    caption: 'Sequential OpenCV decode reads every frame without a duration cap. Timestamp scheduler selects traffic (5 FPS) and road (2 FPS) samples.',
    showBoxes: false,
    showOcr: false,
    showDocket: false,
  },
  {
    id: 'YOLO',
    step: '02',
    label: 'YOLO Detect',
    caption: 'Bike-Helmet-Detectionv2 associates No_Helmet boxes with best-overlapping Bike_Rider detections. PeterHdd YOLO filters potholes inside the road ROI.',
    showBoxes: true,
    showOcr: false,
    showDocket: false,
  },
  {
    id: 'OCR',
    step: '03',
    label: 'OCR Gate',
    caption: 'OpenCV plate detector closes rectangular contours inside the motorcycle crop. PaddleOCR runs strictly on eligible helmet violations.',
    showBoxes: true,
    showOcr: true,
    showDocket: false,
  },
  {
    id: 'DOCKET',
    step: '04',
    label: 'Review Docket',
    caption: 'Reviewer approves or rejects each timestamped incident before JSON/Base64 delivery to a configured authority API (or mock receipt).',
    showBoxes: true,
    showOcr: true,
    showDocket: true,
  },
] as const;

export default function LandingView({ setView, systemStatus }: LandingViewProps) {
  const [demoStageIdx, setDemoStageIdx] = useState(1);
  const stage = DEMO_STAGES[demoStageIdx];

  const tickerText = [
    'DUAL-PASS YOLO PIPELINE',
    'TRAFFIC SAMPLING: 5 FPS',
    'ROAD SAMPLING: 2 FPS',
    'OCR GATED TO HELMET VIOLATIONS',
    systemStatus?.device.cuda_available
      ? `GPU READY: ${systemStatus.device.gpu_name || 'CUDA'}`
      : 'CPU SAFE FALLBACK ACTIVE',
    'HUMAN REVIEW BEFORE DISPATCH',
  ].join('   ■   ');

  return (
    <div className="min-h-screen bg-[#F0EEE9] text-[#0A0A0A] pt-16">
      {/* Exposed telemetry marquee */}
      <div className="brutal-marquee bg-[#0A0A0A] text-[#F0EEE9] border-b-2 border-[#0A0A0A] overflow-hidden py-2">
        <div className="brutal-marquee-track font-mono text-[10px] font-bold uppercase tracking-[0.2em]">
          <span className="pr-10">{tickerText}   ■   </span>
          <span className="pr-10" aria-hidden="true">
            {tickerText}   ■   
          </span>
        </div>
      </div>

      {/* Asymmetric Brutalist Hero + Interactive 3D Road Scanner */}
      <section className="brutal-grid border-b-2 border-[#0A0A0A]">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left editorial column */}
          <div className="lg:col-span-6 p-6 md:p-10 lg:p-14 flex flex-col justify-between border-b-2 lg:border-b-0 lg:border-r-2 border-[#0A0A0A] bg-[#F0EEE9]">
            <div className="space-y-6 brutal-reveal">
              <div className="inline-flex items-center gap-2 border-2 border-[#0A0A0A] bg-[#FAF9F6] px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-widest">
                <span className="w-2 h-2 bg-[#FF3D00] brutal-blink inline-block" />
                Civic Road-Safety Evidence Engine
              </div>

              <h1 className="font-display font-bold uppercase leading-[0.9] tracking-[-0.04em] text-[clamp(2.8rem,6.4vw,5.8rem)]">
                Dashcam
                <br />
                Into <span className="text-[#FF3D00]">Hard</span>
                <br />
                Evidence.
              </h1>

              <p className="text-base md:text-lg text-[#2E2E2B] max-w-xl leading-snug font-medium">
                PARA AI inspects full-length dashcam footage for motorcycle helmet violations and road potholes, gates PaddleOCR to confirmed violations, and prepares human-verified authority reports.
              </p>
            </div>

            <div className="pt-10 flex flex-col sm:flex-row gap-4">
              <button
                onClick={() => setView('UPLOAD')}
                className="brutal-btn flex items-center justify-center gap-2.5 bg-[#FF3D00] text-white border-2 border-[#0A0A0A] px-7 py-4 font-mono text-xs font-bold uppercase tracking-widest cursor-pointer"
              >
                <Upload size={16} strokeWidth={2.5} />
                Ingest Footage
              </button>
              <button
                onClick={() => setView('CITIZEN_DASHBOARD')}
                className="brutal-btn flex items-center justify-center gap-2.5 bg-[#FAF9F6] text-[#0A0A0A] border-2 border-[#0A0A0A] px-7 py-4 font-mono text-xs font-bold uppercase tracking-widest cursor-pointer"
              >
                Open Ledger
                <ArrowRight size={16} strokeWidth={2.5} />
              </button>
            </div>
          </div>

          {/* Right interactive Three.js 3D viewport */}
          <div className="lg:col-span-6 flex flex-col bg-[#0A0A0A] relative">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#F0EEE9]/20 font-mono text-[10px] uppercase tracking-widest text-[#F0EEE9]">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 bg-[#FF3D00] inline-block" />
                3D Spatial Corridor // Move Pointer To Inspect
              </span>
              <span className="text-[#F0EEE9]/60">Three.js WebGL</span>
            </div>
            <RoadScanner3D className="w-full h-[340px] sm:h-[420px] lg:flex-1 lg:min-h-[480px]" />
            <div className="grid grid-cols-3 border-t border-[#F0EEE9]/20 font-mono text-[10px] uppercase text-[#F0EEE9] tnum">
              <div className="px-4 py-2.5 border-r border-[#F0EEE9]/20">
                <span className="text-[#F0EEE9]/50 block">Target A</span>
                <span className="text-[#FF3D00] font-bold">NO_HELMET</span>
              </div>
              <div className="px-4 py-2.5 border-r border-[#F0EEE9]/20">
                <span className="text-[#F0EEE9]/50 block">Target B</span>
                <span className="text-[#FF3D00] font-bold">POTHOLE ROI</span>
              </div>
              <div className="px-4 py-2.5">
                <span className="text-[#F0EEE9]/50 block">Runtime</span>
                <span className="font-bold">
                  {systemStatus?.device.cuda_available ? 'CUDA:0' : 'CPU SAFE'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Exposed specification strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border-b-2 border-[#0A0A0A] bg-[#FAF9F6] font-mono tnum">
        {[
          { k: '01 / Traffic Rate', v: '5 FPS', sub: 'Bike-Helmet-Detectionv2' },
          { k: '02 / Road Rate', v: '2 FPS', sub: 'PeterHdd Pothole Only' },
          { k: '03 / Plate OCR', v: 'GATED', sub: 'Helmet Violations Only' },
          { k: '04 / Video Limit', v: `${systemStatus?.max_upload_size_mb ?? 500} MB`, sub: 'MP4 / MOV / AVI' },
        ].map((spec, idx) => (
          <div
            key={spec.k}
            className={`p-5 md:p-7 ${idx < 3 ? 'border-r border-[#0A0A0A]' : ''} ${idx < 2 ? 'border-b lg:border-b-0 border-[#0A0A0A]' : ''}`}
          >
            <div className="text-[10px] uppercase tracking-widest text-[#52524E]">{spec.k}</div>
            <div className="font-display text-3xl md:text-4xl font-bold tracking-tight mt-2">{spec.v}</div>
            <div className="text-[11px] text-[#52524E] mt-1">{spec.sub}</div>
          </div>
        ))}
      </section>

      {/* Pipeline architecture blocks */}
      <section className="border-b-2 border-[#0A0A0A]">
        <div className="px-6 md:px-10 py-8 border-b-2 border-[#0A0A0A] flex flex-col md:flex-row md:items-end justify-between gap-4 bg-[#F0EEE9]">
          <div>
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#FF3D00]">
              Architecture // Exposed
            </span>
            <h2 className="font-display text-3xl md:text-5xl font-bold uppercase tracking-tight mt-1">
              No Black-Box Claims
            </h2>
          </div>
          <p className="font-mono text-xs text-[#52524E] max-w-md">
            Every step executes deterministically on your video stream. Unreadable plates return UNKNOWN. Missing weights report explicit warnings or fail in strict YOLO mode.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              idx: '01',
              title: 'Helmet Violation',
              icon: <ShieldAlert size={22} strokeWidth={2.2} />,
              body: 'Requires No_Helmet associated with the best-overlapping Bike_Rider box. Pedestrians and cars cannot trigger helmet alerts.',
            },
            {
              idx: '02',
              title: 'Pothole Surface',
              icon: <Construction size={22} strokeWidth={2.2} />,
              body: 'Filters exclusively to the pothole class inside the lower road ROI. Cracks are intentionally excluded per product spec.',
            },
            {
              idx: '03',
              title: 'Spatial Review',
              icon: <Scan size={22} strokeWidth={2.2} />,
              body: 'Every incident saves normalized bounding-box coordinates and seeks the original dashcam stream for human verification.',
            },
            {
              idx: '04',
              title: 'Authority Dispatch',
              icon: <FileText size={22} strokeWidth={2.2} />,
              body: 'Approved incidents only are packaged with Base64 JPEG evidence. Without a configured endpoint, generates a labeled mock docket.',
            },
          ].map((card, i) => (
            <div
              key={card.idx}
              className={`p-7 bg-[#FAF9F6] flex flex-col justify-between min-h-[240px] ${
                i < 3 ? 'border-b-2 lg:border-b-0 lg:border-r-2 border-[#0A0A0A]' : ''
              }`}
            >
              <div className="flex items-start justify-between">
                <span className="font-mono text-xs font-bold bg-[#0A0A0A] text-[#F0EEE9] px-2 py-0.5">
                  {card.idx}
                </span>
                <span className="text-[#FF3D00]">{card.icon}</span>
              </div>
              <div className="mt-8">
                <h3 className="font-display text-xl font-bold uppercase tracking-tight mb-2">
                  {card.title}
                </h3>
                <p className="text-sm text-[#40403C] leading-relaxed">{card.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Frame-Inspection Pipeline Walkthrough (replaces broken Rickroll iframe) */}
      <section className="p-6 md:p-10 lg:p-14 bg-[#0A0A0A] text-[#F0EEE9] border-b-2 border-[#0A0A0A]">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#FF3D00]">
                Interactive Schematic
              </span>
              <h2 className="font-display text-3xl md:text-4xl font-bold uppercase tracking-tight mt-1">
                Inspect Each Inference Gate
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {DEMO_STAGES.map((item, idx) => (
                <button
                  key={item.id}
                  onClick={() => setDemoStageIdx(idx)}
                  className={`px-3.5 py-2 border-2 font-mono text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    demoStageIdx === idx
                      ? 'bg-[#FF3D00] border-[#FF3D00] text-white'
                      : 'bg-transparent border-[#F0EEE9]/30 text-[#F0EEE9] hover:border-[#F0EEE9]'
                  }`}
                >
                  {item.step} {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 border-2 border-[#F0EEE9]/30">
            <div className="lg:col-span-8 bg-[#121212] p-4 border-b-2 lg:border-b-0 lg:border-r-2 border-[#F0EEE9]/30">
              <svg viewBox="0 0 800 420" className="w-full h-auto block border border-[#F0EEE9]/20" role="img" aria-label={`Pipeline stage ${stage.label}`}>
                {/* Road perspective schematic */}
                <rect width="800" height="420" fill="#111111" />
                <polygon points="0,420 260,165 540,165 800,420" fill="#1B1B1B" />
                <line x1="260" y1="165" x2="540" y2="165" stroke="#F0EEE9" strokeOpacity="0.35" strokeDasharray="8 6" />
                <line x1="400" y1="165" x2="400" y2="420" stroke="#F0EEE9" strokeOpacity="0.5" strokeDasharray="18 14" strokeWidth="3" />
                {/* Horizon ROI line */}
                {stage.showBoxes && (
                  <>
                    <line x1="0" y1="147" x2="800" y2="147" stroke="#FF3D00" strokeOpacity="0.7" strokeDasharray="6 4" strokeWidth="1.5" />
                    <text x="16" y="139" fill="#FF3D00" fontFamily="monospace" fontSize="11" fontWeight="700">
                      ROAD_ROI_TOP_RATIO = 0.35
                    </text>
                  </>
                )}
                {/* Stylized bike rider silhouette */}
                <g fill="#2A2A2A" stroke="#F0EEE9" strokeOpacity="0.6" strokeWidth="1.5">
                  <rect x="255" y="205" width="76" height="105" />
                  <circle cx="293" cy="176" r="20" />
                  <circle cx="272" cy="316" r="18" />
                  <circle cx="315" cy="316" r="18" />
                </g>
                {/* Stylized pothole */}
                <ellipse cx="545" cy="325" rx="68" ry="22" fill="#070707" stroke="#F0EEE9" strokeOpacity="0.4" strokeDasharray="4 3" />

                {/* YOLO overlays */}
                {stage.showBoxes && (
                  <>
                    <rect x="238" y="148" width="110" height="190" fill="#FF3D00" fillOpacity="0.08" stroke="#FF3D00" strokeWidth="2.5" />
                    <rect x="238" y="128" width="174" height="20" fill="#FF3D00" />
                    <text x="244" y="142" fill="#FFFFFF" fontFamily="monospace" fontSize="11" fontWeight="700">
                      BIKE_RIDER + NO_HELMET 0.89
                    </text>
                    <rect x="468" y="294" width="154" height="60" fill="#FF3D00" fillOpacity="0.08" stroke="#FF3D00" strokeWidth="2.5" />
                    <rect x="468" y="274" width="124" height="20" fill="#FF3D00" />
                    <text x="474" y="288" fill="#FFFFFF" fontFamily="monospace" fontSize="11" fontWeight="700">
                      POTHOLE 0.78
                    </text>
                  </>
                )}

                {/* OCR gate box */}
                {stage.showOcr && (
                  <>
                    <rect x="268" y="278" width="52" height="20" fill="#0A7A3E" fillOpacity="0.25" stroke="#4ade80" strokeWidth="2" />
                    <line x1="320" y1="288" x2="395" y2="255" stroke="#4ade80" strokeWidth="1.5" />
                    <rect x="395" y="232" width="146" height="40" fill="#0A0A0A" stroke="#4ade80" strokeWidth="2" />
                    <text x="405" y="249" fill="#4ade80" fontFamily="monospace" fontSize="10" fontWeight="700">
                      PADDLE_OCR (GATED)
                    </text>
                    <text x="405" y="264" fill="#FFFFFF" fontFamily="monospace" fontSize="12" fontWeight="700">
                      PLATE // MH12AB1234
                    </text>
                  </>
                )}

                {/* Docket seal */}
                {stage.showDocket && (
                  <g>
                    <rect x="556" y="24" width="220" height="72" fill="#0A7A3E" stroke="#F0EEE9" strokeWidth="2" />
                    <text x="572" y="50" fill="#FFFFFF" fontFamily="monospace" fontSize="11" fontWeight="700">
                      HUMAN REVIEW: APPROVED
                    </text>
                    <text x="572" y="70" fill="#E6FFE9" fontFamily="monospace" fontSize="10">
                      POST /reports/:id/submit
                    </text>
                    <text x="572" y="84" fill="#E6FFE9" fontFamily="monospace" fontSize="10">
                      BASE64 EVIDENCE ATTACHED
                    </text>
                  </g>
                )}

                {/* Frame stamp */}
                <text x="16" y="28" fill="#F0EEE9" fillOpacity="0.7" fontFamily="monospace" fontSize="11">
                  STAGE {stage.step}/04 — {stage.label.toUpperCase()}
                </text>
              </svg>
            </div>

            <div className="lg:col-span-4 p-6 flex flex-col justify-between bg-[#0A0A0A]">
              <div className="space-y-4">
                <div className="font-mono text-xs text-[#FF3D00] font-bold uppercase tracking-widest">
                  Step {stage.step} // {stage.label}
                </div>
                <p className="text-sm text-[#F0EEE9]/85 leading-relaxed">{stage.caption}</p>
                <div className="pt-4 border-t border-[#F0EEE9]/20 space-y-2 font-mono text-[11px] uppercase">
                  <div className="flex items-center gap-2 text-[#F0EEE9]/80">
                    <Check size={14} className="text-[#FF3D00]" />
                    <span>Zero fake detection injection</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#F0EEE9]/80">
                    <Check size={14} className="text-[#FF3D00]" />
                    <span>Cached model &amp; OCR singletons</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#F0EEE9]/80">
                    <Check size={14} className="text-[#FF3D00]" />
                    <span>Auto CUDA-to-CPU fallback</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setView('UPLOAD')}
                className="mt-8 brutal-btn-light w-full bg-[#F0EEE9] text-[#0A0A0A] border-2 border-[#0A0A0A] py-3 font-mono text-xs font-bold uppercase tracking-widest cursor-pointer"
              >
                Run On Real Footage →
              </button>
            </div>
          </div>
        </div>
      </section>

      <footer className="hazard-stripe h-3 w-full" aria-hidden="true" />
    </div>
  );
}
