'use client';

import React, { useId, useMemo } from 'react';
import { ZoomIn, ZoomOut, Maximize2, RotateCcw } from 'lucide-react';
import { computeDagLayout } from '@/lib/curriculum-engine';
import { useMapViewport } from '@/hooks/use-map-viewport';
import { displayFont, monoFont } from '@/lib/fonts';
import type { Curriculum, CurriculumUnit } from '@/lib/types';

interface MapCanvasProps {
  curriculum: Curriculum;
  selectedUnitId: string;
  onSelectUnit: (unitId: string) => void;
}

const NODE_W = 264;
const NODE_H = 152;
const COL_GAP = 48;
const ROW_GAP = 24;
const PAD_X = 24;
const PAD_Y = 24;

function getBriefCardDescription(unit: CurriculumUnit): string {
  if (unit.shortSummary && unit.shortSummary.trim().length > 0) {
    return unit.shortSummary.trim();
  }
  const clean = unit.summary.replace(/\.$/, '').trim();
  if (clean.length <= 54) return clean;
  const beforeColon = clean.split(/[:;]/)[0]?.trim();
  if (beforeColon && beforeColon.length >= 16 && beforeColon.length <= 54) {
    return beforeColon;
  }
  const words = clean.split(/\s+/);
  let out = '';
  for (const w of words) {
    if ((out + ' ' + w).trim().length > 52) break;
    out = (out + ' ' + w).trim();
  }
  return out.replace(/[,;:\-]+$/, '') || clean.slice(0, 50);
}

export function MapCanvas({
  curriculum,
  selectedUnitId,
  onSelectUnit,
}: MapCanvasProps) {
  const helpId = useId();

  const dag = useMemo(
    () =>
      computeDagLayout(
        curriculum.units,
        curriculum.blocks,
        curriculum.sources,
        curriculum.cumulativeAuditsCompleted
      ),
    [curriculum.units, curriculum.blocks, curriculum.sources, curriculum.cumulativeAuditsCompleted]
  );

  const colRowCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const n of dag.nodes) {
      counts.set(n.column, (counts.get(n.column) ?? 0) + 1);
    }
    return counts;
  }, [dag.nodes]);

  const canvasW =
    PAD_X * 2 + dag.maxColumns * NODE_W + Math.max(0, dag.maxColumns - 1) * COL_GAP;
  const canvasH =
    PAD_Y * 2 + dag.maxRows * NODE_H + Math.max(0, dag.maxRows - 1) * ROW_GAP;
  const viewport = useMapViewport({ width: canvasW, height: canvasH });
  const { x, y, zoom } = viewport.camera;

  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const totalInnerH = dag.maxRows * NODE_H + Math.max(0, dag.maxRows - 1) * ROW_GAP;

    for (const n of dag.nodes) {
      const countInCol = colRowCounts.get(n.column) ?? 1;
      const colInnerH = countInCol * NODE_H + Math.max(0, countInCol - 1) * ROW_GAP;
      const offsetY = Math.max(0, (totalInnerH - colInnerH) / 2);

      map.set(n.unit.id, {
        x: PAD_X + n.column * (NODE_W + COL_GAP),
        y: PAD_Y + offsetY + n.row * (NODE_H + ROW_GAP),
      });
    }
    return map;
  }, [dag.nodes, dag.maxRows, colRowCounts]);

  const unitOrderMap = useMemo(() => {
    const m = new Map<string, number>();
    curriculum.units.forEach((u, idx) => m.set(u.id, idx + 1));
    return m;
  }, [curriculum.units]);

  // Sort edges so active (indigo) edges and their arrowheads always paint on top of inactive edges
  const sortedEdges = useMemo(() => {
    return [...dag.edges].sort((a, b) => {
      const aActive = a.from === selectedUnitId || a.to === selectedUnitId ? 1 : 0;
      const bActive = b.from === selectedUnitId || b.to === selectedUnitId ? 1 : 0;
      return aActive - bActive;
    });
  }, [dag.edges, selectedUnitId]);

  return (
    <div className="relative rounded-2xl border border-slate-200/90 bg-[#fafbfd] overflow-hidden pb-14">
      <div
        ref={viewport.viewportRef}
        data-testid="map-canvas-viewport"
        role="region"
        aria-label="Pizarra del mapa"
        aria-describedby={helpId}
        tabIndex={0}
        onPointerDown={viewport.onPointerDown}
        onPointerMove={viewport.onPointerMove}
        onPointerUp={viewport.onPointerEnd}
        onPointerCancel={viewport.onPointerEnd}
        onLostPointerCapture={viewport.onPointerEnd}
        onKeyDown={viewport.onKeyDown}
        onClickCapture={(event) => {
          if (event.detail > 0 && viewport.suppressClick.current) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        className={`relative overflow-clip touch-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 ${
          viewport.isDragging ? 'cursor-grabbing [&_button]:cursor-grabbing' :
            viewport.spacePanning ? 'cursor-grab [&_button]:cursor-grab' : 'cursor-grab'
        }`}
        style={{
          height: Math.min(canvasH, 504),
          backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
          backgroundSize: '20px 20px',
          backgroundPosition: `${x}px ${y}px`,
        }}
      >
          <div
            className="absolute left-0 top-0 origin-top-left"
            style={{
              width: canvasW,
              height: canvasH,
              transform: `translate3d(${x}px, ${y}px, 0) scale(${zoom})`,
            }}
          >
            {/* Smooth Cubic Bezier Connectors + Explicit Full Symmetrical Solid Arrowheads */}
            <svg
              width={canvasW}
              height={canvasH}
              className="absolute inset-0 pointer-events-none overflow-visible"
              aria-hidden="true"
            >
              {sortedEdges.map((edge) => {
                const fromPos = nodePositions.get(edge.from);
                const toPos = nodePositions.get(edge.to);
                if (!fromPos || !toPos) return null;

                const isConnectedToSelected =
                  edge.from === selectedUnitId || edge.to === selectedUnitId;
                const color = isConnectedToSelected ? '#4f46e5' : '#94a3b8';

                const x1 = fromPos.x + NODE_W;
                const y1 = fromPos.y + NODE_H / 2;
                const arrowTipX = toPos.x - 2;
                const arrowBaseX = toPos.x - 10;
                const lineEndX = toPos.x - 9;
                const y2 = toPos.y + NODE_H / 2;
                const midX = (x1 + lineEndX) / 2;

                return (
                  <g key={`${edge.from}-${edge.to}`}>
                    <path
                      d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${lineEndX} ${y2}`}
                      fill="none"
                      stroke={color}
                      strokeWidth={isConnectedToSelected ? 1.8 : 1.4}
                      strokeLinecap="round"
                    />
                    <polygon
                      points={`${arrowTipX},${y2} ${arrowBaseX},${y2 - 4.5} ${arrowBaseX},${y2 + 4.5}`}
                      fill={color}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Clean Step Cards: 01. Title -> Counts -> Brief Description */}
            {dag.nodes.map((node) => {
              const pos = nodePositions.get(node.unit.id);
              if (!pos) return null;
              const isSelected = selectedUnitId === node.unit.id;
              const stepNum = unitOrderMap.get(node.unit.id) ?? 1;
              const paddedNum = String(stepNum).padStart(2, '0');
              const totalSources = node.closedPdfCount + node.autoAiCount;
              const briefDesc = getBriefCardDescription(node.unit);

              return (
                <button
                  key={node.unit.id}
                  type="button"
                  onClick={() => onSelectUnit(node.unit.id)}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(':focus-visible')) {
                      viewport.reveal(pos, { width: NODE_W, height: NODE_H });
                    }
                  }}
                  aria-pressed={isSelected}
                  aria-label={`${paddedNum}. ${node.unit.title}`}
                  style={{
                    left: pos.x,
                    top: pos.y,
                    width: NODE_W,
                    height: NODE_H,
                  }}
                  className={`absolute text-left rounded-2xl border p-4 flex flex-col justify-center gap-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                    isSelected
                      ? 'bg-indigo-50/45 border-indigo-500 ring-2 ring-indigo-500/20 shadow-sm'
                      : 'bg-white border-slate-200/90 hover:border-indigo-300 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                  }`}
                >
                  <h3
                    className={`${displayFont.className} text-base font-bold text-slate-900 leading-snug line-clamp-2`}
                  >
                    {paddedNum}. {node.unit.title}
                  </h3>

                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <span className="tabular-nums">
                      {node.totalBlockCount} {node.totalBlockCount === 1 ? 'tema' : 'temas'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {totalSources} {totalSources === 1 ? 'fuente' : 'fuentes'}
                    </span>
                  </div>

                  <p className="text-sm text-slate-600 leading-snug line-clamp-2">
                    {briefDesc}
                  </p>
                </button>
              );
            })}
          </div>
      </div>

      {/* Minimal Floating Zoom Bar */}
      <div className="absolute bottom-3 left-3.5 z-10 inline-flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-1.5 py-1 shadow-xs">
        <button
          type="button"
          onClick={() => viewport.zoomAtCenter(1.15)}
          aria-label="Acercar mapa"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => viewport.zoomAtCenter(1 / 1.15)}
          aria-label="Alejar mapa"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span
          className={`${monoFont.className} text-xs text-slate-500 tabular-nums px-1.5 select-none`}
        >
          {Math.round(zoom * 100)}%
        </span>
        <span className="w-px h-4 bg-slate-200 mx-0.5" aria-hidden="true" />
        <button
          type="button"
          onClick={viewport.fit}
          aria-label="Ajustar mapa a la pantalla"
          title="Centrar"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={viewport.reset}
          aria-label="Restablecer zoom al 100%"
          title="100%"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      <p id={helpId} className="sr-only">
        Arrastra o usa las flechas para moverte. Usa los controles de zoom o pellizca la pizarra para acercar o alejar.
      </p>
      <p aria-hidden="true" className="hidden sm:block absolute bottom-4 right-4 z-10 text-xs text-slate-500 select-none">
        Arrastra para moverte · Ctrl o ⌘ + rueda para zoom
      </p>
    </div>
  );
}
