"use client";

import { useEffect, useState } from "react";
import { ReceiptText, RefreshCw } from "lucide-react";
import CycleBreakdown from "@/components/tarjetas/CycleBreakdown";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { BreakdownDialogContent } from "@/components/ui/responsive-breakdown";
import { Spinner } from "@/components/ui/spinner";
import { getDashboardPayment } from "@/lib/cardPaymentPresentation";
import { MONTH_NAMES, formatMoney } from "@/lib/dashboardPresentation";
import { todayInMexico } from "@/lib/financialDates";
import { uiFetch } from "@/lib/uiClient";
import { errorMessage, type Cycle, type Dashboard } from "@/lib/uiTypes";
import { useDashboard } from "./DashboardProvider";

export type PaymentCycle = Dashboard["cycles"][number] | NonNullable<Dashboard["projectedCycles"]>[number];

// This child mounts only inside an open dialog. Closing it cancels the read.
function CycleDetail({ cycle, userId, day, retry }: {
  cycle: PaymentCycle; userId: string; day: string; retry: () => void;
}) {
  const [detail, setDetail] = useState<Cycle | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await uiFetch(`/api/card-cycles?cycleId=${encodeURIComponent(cycle.id)}&clientDate=${day}`, {
          expectedUserId: userId, signal: controller.signal, errorMode: "inline",
        });
        const data = await response.json();
        if (!data.cycle || data.cycle.id !== cycle.id) throw new Error("Este ciclo cambió. Actualiza el Dashboard para consultar sus fechas actuales.");
        if (!controller.signal.aborted) setDetail(data.cycle);
      } catch (cause) {
        if (!controller.signal.aborted) setError(errorMessage(cause) || "No se pudo cargar el desglose.");
      }
    }
    void load();
    return () => controller.abort();
  }, [cycle.id, userId, day]);

  if (error) return <Alert variant="destructive"><AlertDescription>
    {error}
    <Button type="button" variant="outline" className="mt-2 min-h-11" onClick={retry}><RefreshCw /> Reintentar</Button>
  </AlertDescription></Alert>;
  if (!detail) return <p role="status" className="flex items-center justify-center gap-2 py-12 text-sm"><Spinner /> Cargando desglose…</p>;
  const today = new Date(`${day}T12:00:00Z`);
  const payment = getDashboardPayment(detail, today);
  const changed = payment.amount !== getDashboardPayment(cycle, today).amount;
  return <div className="grid min-w-0 gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>{payment.isStatement ? "Pago del período" : "Pago estimado"}{!("displayStatus" in cycle) && " · Fechas proyectadas"}</span>
      <strong className="text-lg tabular-nums">{formatMoney(payment.amount)}</strong>
    </div>
    {changed && <p role="status" className="text-sm text-warning">El importe cambió desde que abriste el Dashboard. Aquí se muestra el cálculo actualizado.</p>}
    <CycleBreakdown cycle={detail} showEstimateSummary={false} />
  </div>;
}

export default function PaymentBreakdown({ cycle, className }: { cycle: PaymentCycle; className?: string }) {
  const { userId, today } = useDashboard();
  const [attempt, setAttempt] = useState(0);
  const day = todayInMexico(today);
  return <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" className={className} aria-label={`Ver desglose de ${cycle.card.name}`}>
        <ReceiptText aria-hidden="true" /> Desglose
      </Button>
    </DialogTrigger>
    <BreakdownDialogContent title={`Desglose · ${cycle.card.name} · ${MONTH_NAMES[cycle.month - 1]} ${cycle.year}`}>
      {userId && <CycleDetail key={`${userId}:${cycle.id}:${day}:${attempt}`} cycle={cycle} userId={userId} day={day} retry={() => setAttempt(value => value + 1)} />}
    </BreakdownDialogContent>
  </Dialog>;
}
