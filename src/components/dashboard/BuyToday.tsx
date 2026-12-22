"use client";

import { useState } from "react";
import { CalendarClock, ChevronDown, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatMoney } from "@/lib/dashboardPresentation";
import { purchaseOptions } from "@/lib/dashboardPurchaseOptions";
import { todayInMexico } from "@/lib/financialDates";
import type { Dashboard } from "@/lib/uiTypes";
import PaymentBreakdown, { type PaymentCycle } from "./PaymentBreakdown";

const shortDate = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const date = (value: string) => shortDate.format(new Date(value));
const days = (count: number) => count === 1 ? "1 día" : `${count} días`;
type Option = ReturnType<typeof purchaseOptions<PaymentCycle>>["byPayment"][number];

function Highlight({ option, deadline, ties }: { option: Option; deadline?: boolean; ties: number }) {
  const { cycle, amount, days: count } = option;
  const Icon = deadline ? CalendarClock : Wallet;
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className={deadline ? "rounded-lg bg-(--notice-card)/10 p-2 text-(--notice-card)" : "rounded-lg bg-success/10 p-2 text-success"}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">
          {deadline ? "Más tiempo para pagar" : "Menor pago estimado"}
          {ties > 1 && ` · Empate entre ${ties}`}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-base font-semibold">
          <span className="wrap-anywhere">{cycle.card.name}</span>
          <span className={deadline ? "text-(--notice-card) tabular-nums" : "text-success tabular-nums"}>
            {deadline ? days(count) : formatMoney(amount)}
          </span>
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Vence el {date(cycle.dueDate)} · {deadline ? formatMoney(amount) : days(count)}
          {option.cutsToday && <span className="text-warning"> · Corta hoy</span>}
        </p>
      </div>
    </div>
  );
}

export default function BuyToday({ dashboard, today }: { dashboard: Dashboard; today: Date }) {
  const [byTime, setByTime] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { byPayment, byDeadline } = purchaseOptions<PaymentCycle>([
    ...dashboard.cycles, ...(dashboard.projectedCycles ?? []), ...(dashboard.todayProjections ?? []),
  ], today);
  const lowest = byPayment[0], latest = byDeadline[0];
  if (!dashboard.payments.length) return null;
  if (!lowest || !latest) return <p className="mb-4 text-sm text-muted-foreground">
    Para comparar una compra de hoy, revisa en Tarjetas las fechas de tus ciclos.
  </p>;
  const unavailable = dashboard.payments.length - byPayment.length;
  const rows = byTime ? byDeadline : byPayment;
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} asChild>
      <section aria-label="Si compras hoy" className="@container mb-4 rounded-2xl border bg-card p-4">
        <div className="grid items-center gap-4 @lg:grid-cols-2 @5xl:grid-cols-[1fr_1.25fr_1.25fr_auto]">
          <div className="@lg:col-span-2 @5xl:col-span-1">
            <h2 className="font-semibold">Si compras hoy <span className="ml-1 text-xs font-normal text-muted-foreground">{date(todayInMexico(today))}</span></h2>
            <p className="mt-1 text-xs text-muted-foreground">Estimaciones antes de sumar tu compra.</p>
          </div>
          <Highlight option={lowest} ties={byPayment.filter(item => item.amount === lowest.amount).length} />
          <Highlight option={latest} deadline ties={byDeadline.filter(item => item.days === latest.days).length} />
          <CollapsibleTrigger asChild>
            <Button type="button" variant="outline" className="min-h-11 gap-2 @lg:col-span-2 @5xl:col-span-1 @5xl:min-h-9">
              {expanded ? "Ocultar comparación" : "Comparar tarjetas"}
              <ChevronDown aria-hidden="true" className={expanded ? "rotate-180" : ""} />
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="mt-4 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1" role="group" aria-label="Ordenar tarjetas">
              <Button type="button" className="min-h-11 md:min-h-8" variant={byTime ? "ghost" : "secondary"} aria-pressed={!byTime} onClick={() => setByTime(false)}>Menor pago</Button>
              <Button type="button" className="min-h-11 md:min-h-8" variant={byTime ? "secondary" : "ghost"} aria-pressed={byTime} onClick={() => setByTime(true)}>Más plazo</Button>
            </div>
            <p className="text-xs text-muted-foreground">Se compara el ciclo en que entraría la compra si se registra hoy. El crédito disponible puede variar.</p>
          </div>
          <ol className="mt-3 divide-y">
            {rows.map(({ cycle, amount, days: count, cutsToday }) => (
              <li key={cycle.id} className="grid min-w-0 grid-cols-2 items-center gap-x-3 gap-y-2 py-3 text-sm @3xl:grid-cols-[1fr_1fr_1fr_1.2fr_auto]">
                <div className="wrap-anywhere font-semibold">{cycle.card.name}
                  {!("displayStatus" in cycle) && <span className="block text-xs font-normal text-muted-foreground">Proyección</span>}
                </div>
                <div className="text-right tabular-nums @3xl:text-left">
                  <span className="block text-xs text-muted-foreground">Pago estimado</span>
                  <span className={!byTime ? "font-semibold text-success" : ""}>{formatMoney(amount)}</span>
                </div>
                <div><span className="block text-xs text-muted-foreground">Corte</span>
                  {cutsToday ? <span className="text-warning">Hoy</span> : date(cycle.cutDate)}
                </div>
                <div className="text-right @3xl:text-left">
                  <span className="block text-xs text-muted-foreground">Límite de pago</span>
                  <span className={byTime ? "font-semibold text-(--notice-card)" : ""}>{date(cycle.dueDate)} · {days(count)}</span>
                </div>
                <PaymentBreakdown cycle={cycle} className="col-span-2 min-h-11 @3xl:col-span-1 @3xl:min-h-8" />
              </li>
            ))}
          </ol>
          {unavailable > 0 && <p className="mt-2 text-xs text-muted-foreground">Tarjetas sin un ciclo único abierto para hoy · {unavailable}</p>}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
