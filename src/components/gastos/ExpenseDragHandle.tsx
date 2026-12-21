"use client";

import { GripVertical } from "lucide-react";
import type { PointerEvent } from "react";
import { useEffect, useRef } from "react";

type Props = {
  concept: string;
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
};

const HOLD_MS = 300;

export function ExpenseDragHandle({ concept, index, count, onMove }: Props) {
  const cancel = useRef<(() => void) | null>(null);
  // Un cambio de lista, fecha o cuenta invalida las posiciones del gesto.
  useEffect(() => () => cancel.current?.(), [onMove]);

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    cancel.current?.();
    const handle = event.currentTarget;
    const group = handle.closest('[data-slot="item-group"]');
    if (!group) return;
    const cards = Array.from(group.querySelectorAll<HTMLElement>("[data-movable-expense]"));
    const source = cards[index];
    if (!source || cards.length !== count) return;

    const { pointerId, clientY: startY, clientX: startX } = event;
    handle.setPointerCapture(pointerId);
    const startScroll = window.scrollY;
    const bounds = cards.map(card => card.getBoundingClientRect());
    const origin = bounds[index]!;
    let y = startY;
    let target = index;
    let active = false;
    let frame = 0;

    function draw() {
      const offset = y - startY + window.scrollY - startScroll;
      const center = origin.top + origin.height / 2 + offset;
      const next = bounds.findIndex(rect => center < rect.bottom);
      const destination = next < 0 ? count - 1 : next;
      const top = bounds[0]!.top - origin.top;
      const bottom = bounds[count - 1]!.bottom - origin.bottom;
      source!.style.transform = `translateY(${Math.min(bottom, Math.max(top, offset))}px)`;
      if (target !== destination) {
        delete cards[target]!.dataset.insert;
        target = destination;
        if (index !== target) cards[target]!.dataset.insert = target < index ? "before" : "after";
      }
    }

    function scroll() {
      if (!active) return;
      const limit = window.innerHeight - 72;
      const delta = y < 80 ? Math.max(-14, (y - 80) / 4) : y > limit ? Math.min(14, (y - limit) / 4) : 0;
      if (delta) {
        window.scrollBy(0, delta);
        draw();
      }
      frame = requestAnimationFrame(scroll);
    }

    const timer = window.setTimeout(() => {
      active = true;
      source.dataset.dragging = "true";
      draw();
      frame = requestAnimationFrame(scroll);
    }, event.pointerType === "mouse" ? 0 : HOLD_MS);

    function finish() {
      active = false;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      delete source!.dataset.dragging;
      delete cards[target]!.dataset.insert;
      source!.style.removeProperty("transform");
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", drop);
      handle.removeEventListener("pointercancel", finish);
      handle.removeEventListener("lostpointercapture", finish);
      window.removeEventListener("blur", finish);
      window.removeEventListener("resize", finish);
      window.removeEventListener("keydown", escape);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      cancel.current = null;
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") finish();
    }
    function move(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      if (active) draw();
      else if (Math.hypot(e.clientX - startX, y - startY) > 10) finish();
    }
    function drop(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointerId) return;
      const commit = active && index !== target;
      finish();
      if (commit) onMove(index, target);
    }
    cancel.current = finish;
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", drop);
    handle.addEventListener("pointercancel", finish);
    handle.addEventListener("lostpointercapture", finish);
    window.addEventListener("blur", finish);
    window.addEventListener("resize", finish);
    window.addEventListener("keydown", escape);
  }

  return (
    <button type="button" data-day-handle
      className="-ml-2 flex min-h-12 w-11 shrink-0 touch-none flex-col items-center justify-center gap-1 self-start rounded-md text-muted-foreground outline-none select-none focus-visible:ring-2 focus-visible:ring-action active:bg-action/10 active:text-action [-webkit-touch-callout:none]"
      aria-label={`Mover ${concept}, posición ${index + 1} de ${count}`}
      aria-keyshortcuts="ArrowUp ArrowDown Home End"
      onPointerDown={start}
      onContextMenu={event => event.preventDefault()}
      onKeyDown={event => {
        const target = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: count - 1 };
        if (!(event.key in target)) return;
        event.preventDefault();
        onMove(index, target[event.key as keyof typeof target]);
      }}
    >
      <GripVertical className="size-5" aria-hidden="true" />
      <span className="font-semibold tabular-nums">{index + 1}</span>
    </button>
  );
}
