"use client";

import type { ColumnDef, Row } from "@tanstack/react-table";
import { CircleCheck, CircleDashed, GripVertical, RotateCcw } from "lucide-react";
import type { ComponentProps } from "react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/sonner";
import {
  DAY_ORDER_CHANGED, completedDaysKey, dayOrderKey, dayOrderSnapshot, movePurchase, orderPositions,
  readDayPreference, saveDayPreference, setDayComplete, sortByDayOrder,
} from "@/lib/expenseDayOrder";
import { uiFetch } from "@/lib/uiClient";
import type { ExpenseRow } from "@/lib/uiTypes";
import { cn } from "@/lib/utils";

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(DAY_ORDER_CHANGED, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(DAY_ORDER_CHANGED, notify);
  };
}

function usePreference(key: string | null) {
  const raw = useSyncExternalStore(subscribe, () => key && dayOrderSnapshot(key), () => null);
  return useMemo(() => ({ raw, values: readDayPreference(raw) }), [raw]);
}

// Las páginas se reúnen solo al pedir ordenar un día que no cabe en la tabla.
async function loadDay(userId: string, day: string, signal: AbortSignal) {
  const rows: ExpenseRow[] = [];
  const params = new URLSearchParams({ userId, startDate: day, endDate: day, pageSize: "100" });
  for (let page = 1; ; page++) {
    params.set("page", String(page));
    const response = await uiFetch(`/api/expenses?${params}`, { expectedUserId: userId, signal, errorMode: "inline" });
    const data = await response.json();
    signal.throwIfAborted();
    rows.push(...data.expenses);
    if (page >= (data.pageCount ?? 1)) {
      if (new Set(rows.map(row => row.id)).size !== rows.length || rows.length !== (data.totalCount ?? rows.length)) {
        throw new Error("Cambió la lista de compras.");
      }
      return rows;
    }
  }
}

type DayTableOptions = {
  userId?: string;
  mobile: boolean;
  day: string;
  rows: ExpenseRow[];
  defaultSort: boolean;
  filtered: boolean;
  paginated: boolean;
  showWholeDay: () => void;
};

export function useExpenseDayOrder({ userId, mobile, day, rows, defaultSort, filtered, paginated, showWholeDay }: DayTableOptions) {
  const key = userId && day ? dayOrderKey(userId, day) : null;
  const order = usePreference(key);
  const completed = usePreference(userId ? completedDaysKey(userId) : null);
  const completedDays = useMemo(() => new Set(completed.values), [completed]);
  const complete = completedDays.has(day);
  const [expansion, setExpansion] = useState<{ source: ExpenseRow[]; rows?: ExpenseRow[] } | null>(null);
  const active = key && defaultSort && !filtered;
  const expanded = active && paginated && expansion?.source === rows ? expansion : null;
  const allRows = expanded?.rows ?? rows;
  const wholeDay = !!key && !filtered && (!paginated || !!expanded?.rows);
  const draggable = wholeDay && defaultSort && allRows.length > 1;
  const positions = useMemo(() => orderPositions(order.values, wholeDay ? allRows : undefined), [order, wholeDay, allRows]);
  const tableRows = useMemo(() => positions.size && defaultSort && (!paginated || expanded?.rows)
    ? sortByDayOrder(allRows, positions) : allRows, [positions, defaultSort, paginated, expanded, allRows]);

  useEffect(() => {
    if (!userId || !expanded || expanded.rows) return;
    const controller = new AbortController();
    loadDay(userId, day, controller.signal).then(result => {
      if (!controller.signal.aborted) setExpansion({ source: rows, rows: result });
    }).catch(() => {
      if (controller.signal.aborted) return;
      setExpansion(null);
      toast.error("No se pudieron reunir las compras del día. Vuelve a intentarlo.");
    });
    return () => controller.abort();
  }, [userId, day, rows, expanded]);

  const save = useCallback((ids: string[]) => {
    if (!key) return;
    try {
      if (window.localStorage.getItem(key) !== order.raw) {
        toast.error("El orden cambió en otra pestaña. Vuelve a mover la compra.");
        return;
      }
      saveDayPreference(key, ids);
    } catch {
      toast.error("No se pudo guardar el orden en este navegador.");
    }
  }, [key, order]);

  const move = useCallback((from: number, to: number) => {
    const ids = tableRows.map(row => row.id);
    const next = movePurchase(ids, from, to);
    if (next !== ids) save(next);
  }, [tableRows, save]);

  const [drag, setDrag] = useState<{ source: ExpenseRow[]; from: number; over: number } | null>(null);
  const current = draggable && drag?.source === tableRows ? drag : null;
  const column = useMemo<ColumnDef<ExpenseRow> | null>(() => {
    if (!draggable || mobile) return null;
    return {
      id: "dayOrder",
      header: "Orden",
      enableSorting: false,
      cell: ({ row }) => (
        <button
          type="button"
          draggable
          data-day-handle
          aria-label={`Mover ${row.original.concept}, posición ${row.index + 1} de ${tableRows.length}`}
          aria-keyshortcuts="ArrowUp ArrowDown Home End"
          title="Arrastra o usa las flechas ↑ y ↓ para cambiar la posición"
          className="inline-flex h-7 cursor-grab items-center gap-1 rounded-md px-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none active:cursor-grabbing"
          onDragStart={event => {
            const tr = event.currentTarget.closest("tr");
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", String(row.index + 1));
            if (tr) {
              const rect = tr.getBoundingClientRect();
              event.dataTransfer.setDragImage(tr, event.clientX - rect.left, event.clientY - rect.top);
            }
            setDrag({ source: tableRows, from: row.index, over: row.index });
          }}
          onDragEnd={() => setDrag(null)}
          onKeyDown={event => {
            const target = { ArrowUp: row.index - 1, ArrowDown: row.index + 1, Home: 0, End: tableRows.length - 1 };
            if (!(event.key in target)) return;
            event.preventDefault();
            const to = target[event.key as keyof typeof target];
            const body = event.currentTarget.closest("tbody");
            move(row.index, to);
            requestAnimationFrame(() => body?.querySelectorAll<HTMLButtonElement>("[data-day-handle]")[to]?.focus());
          }}
        >
          <GripVertical className="size-4" aria-hidden="true" />
          <span className="min-w-5 text-center text-xs font-medium text-foreground tabular-nums">{row.index + 1}</span>
        </button>
      ),
    };
  }, [draggable, mobile, tableRows, move]);

  function rowProps(row: Row<ExpenseRow>): ComponentProps<"tr"> {
    if (!current) return {};
    const target = current.over === row.index && current.from !== row.index;
    return {
      className: cn(
        row.index === current.from && "opacity-40",
        target && "bg-action/10",
        target && (row.index < current.from ? "[&>td]:shadow-[inset_0_2px_var(--action)]" : "[&>td]:shadow-[inset_0_-2px_var(--action)]"),
      ),
      onDragOver(event) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (current.over !== row.index) setDrag({ ...current, over: row.index });
      },
      onDrop(event) {
        event.preventDefault();
        setDrag(null);
        move(current.from, row.index);
      },
    };
  }

  function toggleComplete() {
    if (!userId || !day) return;
    try {
      setDayComplete(userId, day, !complete);
    } catch {
      toast.error("No se pudo guardar la marca del día en este navegador.");
    }
  }

  const toolbar = key ? (
    <>
      <Button type="button" variant="outline" aria-pressed={complete} onClick={toggleComplete}
        className={cn("gap-1.5", mobile && "flex-1", complete && "border-action/30 bg-action/10 text-action hover:bg-action/15 hover:text-action dark:bg-action/10")}
        title={complete ? "Volver a dejar el día pendiente" : "Marcar el registro de todo el día como completo"}>
        {complete ? <CircleCheck aria-hidden="true" /> : <CircleDashed aria-hidden="true" />}
        {complete ? "Día completo" : "Marcar día como completo"}
      </Button>
      {complete && <Button type="button" size="sm" variant="ghost" onClick={toggleComplete}>Reabrir</Button>}
      {!active ? (
        <Button type="button" variant="link" onClick={showWholeDay}>
          {filtered ? "Ver día completo para ordenar" : "Volver al orden del día"}
        </Button>
      ) : paginated && !expanded?.rows ? (
        <Button type="button" variant="link" disabled={!!expanded} onClick={() => setExpansion({ source: rows })}>
          {expanded ? <><Spinner /> Cargando día…</> : "Ver día completo para ordenar"}
        </Button>
      ) : draggable ? (
        <>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground max-md:order-last max-md:w-full max-md:text-sm">
            <GripVertical aria-hidden="true" className="size-4" />
            {mobile ? "Mantén pulsados los puntos y arrastra." : "Arrastra para ordenar"}
          </span>
          {(mobile || positions.size > 0) && (
            <Button type="button" variant="ghost" size={mobile ? "icon" : "sm"}
              className={mobile ? "size-11" : undefined}
              aria-label="Restablecer orden" title="Restablecer orden" disabled={!positions.size} onClick={() => save([])}>
              <RotateCcw aria-hidden="true" />{!mobile && "Restablecer orden"}
            </Button>
          )}
        </>
      ) : null}
      {expanded?.rows && <Button type="button" variant="ghost" size="sm" onClick={() => setExpansion(null)}>Volver a páginas</Button>}
    </>
  ) : null;

  return { completedDays, positions, tableRows, column, rowProps, toolbar, expanded: !!expanded?.rows,
    moveOnMobile: mobile && draggable ? move : undefined };
}
