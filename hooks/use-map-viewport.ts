'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface Camera extends Point {
  zoom: number;
}

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 2;
const DRAG_THRESHOLD = 5;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function useMapViewport(canvas: Size) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const size = useRef<Size>({ width: 0, height: 0 });
  const pointers = useRef(new Map<number, Point>());
  const start = useRef<Point | null>(null);
  const suppressClick = useRef(false);
  const spaceHeld = useRef(false);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [isDragging, setIsDragging] = useState(false);
  const [spacePanning, setSpacePanning] = useState(false);
  const { width, height } = canvas;

  const move = useCallback((change: (current: Camera) => Camera) => {
    const view = size.current;
    setCamera((current) => {
      const next = change(current);
      // Keep part of the map in reach even when the canvas is smaller than the viewport.
      const insetX = Math.min(64, view.width / 2, width * next.zoom);
      const insetY = Math.min(64, view.height / 2, height * next.zoom);
      return {
        x: clamp(next.x, insetX - width * next.zoom, view.width - insetX),
        y: clamp(next.y, insetY - height * next.zoom, view.height - insetY),
        zoom: next.zoom,
      };
    });
  }, [width, height]);

  const localPoint = useCallback((point: Point): Point => {
    const bounds = viewportRef.current?.getBoundingClientRect();
    return { x: point.x - (bounds?.left ?? 0), y: point.y - (bounds?.top ?? 0) };
  }, []);

  const zoomBy = useCallback((factor: number, from: Point, to = from) => {
    move((current) => {
      const zoom = clamp(current.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = zoom / current.zoom;
      return {
        x: to.x - (from.x - current.x) * ratio,
        y: to.y - (from.y - current.y) * ratio,
        zoom,
      };
    });
  }, [move]);

  function zoomAtCenter(factor: number) {
    const view = size.current;
    zoomBy(factor, { x: view.width / 2, y: view.height / 2 });
  }

  function fit() {
    const view = size.current;
    const zoom = clamp(Math.min((view.width - 24) / width, (view.height - 24) / height), MIN_ZOOM, 1);
    setCamera({ x: (view.width - width * zoom) / 2, y: (view.height - height * zoom) / 2, zoom });
  }

  function reset() {
    const view = size.current;
    setCamera({ zoom: 1, x: Math.max(0, (view.width - width) / 2), y: Math.max(0, (view.height - height) / 2) });
  }

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    function measure() {
      if (!viewport) return;
      const previous = size.current;
      const next = { width: viewport.clientWidth, height: viewport.clientHeight };
      size.current = next;
      if (previous.width === 0) {
        setCamera({ zoom: 1, x: Math.max(0, (next.width - width) / 2), y: Math.max(0, (next.height - height) / 2) });
      } else {
        setCamera((current) => ({
          ...current,
          x: current.x + (next.width - previous.width) / 2,
          y: current.y + (next.height - previous.height) / 2,
        }));
      }
    }

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [width, height]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    function startSpace(event: globalThis.KeyboardEvent) {
      if (event.code !== 'Space' || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target.closest('button, input, select, textarea, a, [contenteditable], [role="dialog"], dialog')) return;
      if (document.activeElement !== viewport && !viewport?.matches(':hover')) return;
      event.preventDefault();
      spaceHeld.current = true;
      setSpacePanning(true);
    }

    function stopSpace(event?: globalThis.KeyboardEvent) {
      if (event && event.code !== 'Space') return;
      spaceHeld.current = false;
      setSpacePanning(false);
    }

    window.addEventListener('keydown', startSpace);
    window.addEventListener('keyup', stopSpace);
    const onBlur = () => stopSpace();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', startSpace);
      window.removeEventListener('keyup', stopSpace);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.current.height : 1;
      if (event.ctrlKey || event.metaKey) {
        zoomBy(Math.exp(clamp(-event.deltaY * unit * 0.004, -1, 1)), localPoint({ x: event.clientX, y: event.clientY }));
        return;
      }
      const horizontal = event.shiftKey && event.deltaX === 0;
      move((current) => ({
        ...current,
        x: current.x - (horizontal ? event.deltaY : event.deltaX) * unit,
        y: current.y - (horizontal ? 0 : event.deltaY) * unit,
      }));
    }

    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [localPoint, move, zoomBy]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    if ((event.button !== 0 && event.button !== 1) || active.size >= 2) return;

    const point = { x: event.clientX, y: event.clientY };
    if (active.size === 0) {
      start.current = point;
      suppressClick.current = spaceHeld.current || event.button === 1;
    } else {
      suppressClick.current = true;
    }

    active.set(event.pointerId, point);
    if (spaceHeld.current || event.button === 1) event.preventDefault();
    const target = event.target instanceof Element ? event.target : event.currentTarget;
    target.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    const previous = active.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    active.set(event.pointerId, next);

    if (active.size === 2) {
      const other = [...active].find(([id]) => id !== event.pointerId)?.[1];
      if (!other) return;
      const distance = Math.hypot(previous.x - other.x, previous.y - other.y);
      const nextDistance = Math.hypot(next.x - other.x, next.y - other.y);
      const from = localPoint({ x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 });
      const to = localPoint({ x: (next.x + other.x) / 2, y: (next.y + other.y) / 2 });
      setIsDragging(true);
      zoomBy(distance > 0 ? nextDistance / distance : 1, from, to);
      return;
    }

    const origin = suppressClick.current ? previous : start.current ?? previous;
    const dx = next.x - origin.x;
    const dy = next.y - origin.y;
    if (!suppressClick.current && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

    suppressClick.current = true;
    setIsDragging(true);
    move((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    if (pointers.current.size === 0) {
      start.current = null;
      setIsDragging(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const directions: Record<string, Point> = {
      ArrowLeft: { x: 64, y: 0 },
      ArrowRight: { x: -64, y: 0 },
      ArrowUp: { x: 0, y: 64 },
      ArrowDown: { x: 0, y: -64 },
    };
    const direction = directions[event.key];
    if (direction) {
      event.preventDefault();
      move((current) => ({ ...current, x: current.x + direction.x, y: current.y + direction.y }));
    } else if (event.key === '+' || event.key === '-' || event.key === '=') {
      event.preventDefault();
      zoomAtCenter(event.key === '-' ? 1 / 1.15 : 1.15);
    }
  }

  function reveal(point: Point, node: Size) {
    const view = size.current;
    move((current) => {
      const x = current.x + point.x * current.zoom;
      const y = current.y + point.y * current.zoom;
      const nodeWidth = node.width * current.zoom;
      const nodeHeight = node.height * current.zoom;
      const nextX = clamp(x, 8, Math.max(8, view.width - nodeWidth - 8));
      const nextY = clamp(y, 8, Math.max(8, view.height - nodeHeight - 8));
      return { ...current, x: current.x + nextX - x, y: current.y + nextY - y };
    });
  }

  return {
    viewportRef, camera, isDragging, spacePanning, suppressClick,
    fit, reset, zoomAtCenter, reveal, onKeyDown, onPointerDown, onPointerMove, onPointerEnd,
  };
}
