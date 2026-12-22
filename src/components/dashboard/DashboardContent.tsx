"use client";
import BuyToday from "./BuyToday";
import PaymentBreakdown, { type PaymentCycle } from "./PaymentBreakdown";
import CyclePeriodHelp from "@/components/dashboard/CyclePeriodHelp";
import { Button } from "@/components/ui/button";
import { useDashboard } from "@/components/dashboard/DashboardProvider";
import PageSkeleton from "@/components/layout/PageSkeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { Item, ItemContent } from "@/components/ui/item";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatPaymentDeadline, getDashboardDeadline, getDashboardPayment } from "@/lib/cardPaymentPresentation";
import { MONTH_NAMES, formatCompactDate, formatMoney } from "@/lib/dashboardPresentation";
import { cn } from "@/lib/utils";
import { CalendarClock, ChevronLeft, ChevronRight, CircleCheck } from "lucide-react";

function getLastDayOfMonthUtc(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function createUtcDate(year: number, monthIndex: number, day: number) {
  return new Date(Date.UTC(year, monthIndex, day, 12, 0, 0));
}

function adjustPayrollDateIfWeekend(date: Date) {
  const adjustedDate = new Date(date);
  const dayOfWeek = adjustedDate.getUTCDay();

  // Domingo → viernes anterior
  if (dayOfWeek === 0) {
    adjustedDate.setUTCDate(adjustedDate.getUTCDate() - 2);
  }

  // Sábado → viernes anterior
  if (dayOfWeek === 6) {
    adjustedDate.setUTCDate(adjustedDate.getUTCDate() - 1);
  }

  return adjustedDate;
}

function getPayrollCandidatesAroundDueDate(dueDate: Date) {
  const year = dueDate.getUTCFullYear();
  const monthIndex = dueDate.getUTCMonth();

  const monthsToCheck = [
    new Date(Date.UTC(year, monthIndex - 1, 1, 12)),
    new Date(Date.UTC(year, monthIndex, 1, 12)),
  ];

  return monthsToCheck.flatMap((monthDate) => {
    const candidateYear = monthDate.getUTCFullYear();
    const candidateMonthIndex = monthDate.getUTCMonth();

    const lastDay = getLastDayOfMonthUtc(candidateYear, candidateMonthIndex);

    const payroll15 = adjustPayrollDateIfWeekend(
      createUtcDate(candidateYear, candidateMonthIndex, 15),
    );

    const payroll30 = adjustPayrollDateIfWeekend(
      createUtcDate(candidateYear, candidateMonthIndex, Math.min(30, lastDay)),
    );

    return [
      {
        group: "Q15",
        payrollDate: payroll15,
      },
      {
        group: "Q30",
        payrollDate: payroll30,
      },
    ];
  });
}

function getPayrollGroupForDueDate(dueDateString: string) {
  const dueDate = new Date(dueDateString);

  const candidates = getPayrollCandidatesAroundDueDate(dueDate)
    .filter((candidate) => {
      return candidate.payrollDate.getTime() <= dueDate.getTime();
    })
    .sort((a, b) => {
      return b.payrollDate.getTime() - a.payrollDate.getTime();
    });

  return (
    candidates[0] || {
      group: "Q30",
      payrollDate: dueDate,
    }
  );
}

function getPayrollAccentClass(dueDateString: string) {
  const { group } = getPayrollGroupForDueDate(dueDateString);

  if (group === "Q15") {
    return "border-l-4 border-l-cyan-400/70";
  }

  return "border-l-4 border-l-pink-400/70";
}



function getStatusLabel(status: string) {
  const labels: Record<string, string> = {
    PROJECTED: "Proyectado",
    OPEN: "Abierto",
    CUT: "Cortado",
    PAYMENT_PENDING: "Pendiente",
    PAID: "Pagado",
    PARTIALLY_PAID: "Pago parcial",
    NO_PAYMENT_DUE: "Sin importe por pagar",
    OVERDUE: "Vencido",
  };

  return labels[status] || status || "-";
}

function getStatusBadgeClass(status: string) {
  const classes: Record<string, string> = {
    PARTIALLY_PAID: "border-warning/30 bg-warning/10 text-warning",
    NO_PAYMENT_DUE: "border-border bg-muted text-muted-foreground",
    PAID: "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300",
    OVERDUE: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300",
    OPEN: "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
    CUT: "bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
    PAYMENT_PENDING:
      "bg-yellow-50 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300",
  };

  return classes[status] || "border-border bg-muted text-muted-foreground";
}


function PaymentPeriodPicker({ period, current, onChange }: {
  period: number; current: number; onChange: (period: number) => void;
}) {
  const year = Math.floor(period / 12);
  const options = [year - 1, year, year + 1]
    .filter(y => y >= 1900 && y <= 9998)
    .flatMap(y => MONTH_NAMES.map((name, index) => ({
      value: String(y * 12 + index), label: `${name} ${y}`,
    })));
  return (
    <div className="flex w-full flex-wrap items-center justify-center gap-2 md:w-auto">
      <div className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 md:flex md:w-auto">
        <Button type="button" variant="outline" size="icon-lg" className="size-11 md:size-8"
          aria-label="Mes anterior" disabled={period === 1900 * 12} onClick={() => onChange(period - 1)}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <ResponsiveSelect
          value={String(period)}
          onValueChange={value => onChange(Number(value))}
          aria-label={`Mes de pagos de tarjetas: ${MONTH_NAMES[period % 12]} ${year}`}
          title="Mes de pagos de tarjetas"
          className="h-11 md:w-40 md:data-[size=default]:h-8"
          options={options}
        />
        <Button type="button" variant="outline" size="icon-lg" className="size-11 md:size-8"
          aria-label="Mes siguiente" disabled={period === 9998 * 12 + 11} onClick={() => onChange(period + 1)}>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <Button type="button" variant="ghost" disabled={period === current}
        className="h-11 disabled:hidden md:h-8 md:disabled:inline-flex" onClick={() => onChange(current)}>
        Mes actual
      </Button>
      <span role="status" className="sr-only">Mes de corte, {MONTH_NAMES[period % 12]} {year}</span>
    </div>
  );
}

export default function DashboardContent() {
  const { dashboard, summary, isLoading, error, today: now,
    analysisYear, currentPeriod, paymentPeriod, setPaymentPeriod } = useDashboard();
  const mobile = useIsMobile();
  const monthIndex = paymentPeriod % 12;

  const cycles = dashboard?.cycles ?? [];
  const selected = [...cycles, ...(dashboard?.projectedCycles ?? [])]
    .filter(cycle => cycle.year === analysisYear && cycle.month === monthIndex + 1)
    .sort((a, b) => Date.parse(a.dueDate) - Date.parse(b.dueDate));
  const picker = <PaymentPeriodPicker period={paymentPeriod} current={currentPeriod} onChange={setPaymentPeriod} />;
  const payments = isLoading ? (
    <p role="status" className="py-10 text-center text-sm text-muted-foreground">Cargando pagos…</p>
  ) : dashboard ? <PaymentsTable items={selected} today={now} mobile={mobile} /> : null;

  if (isLoading && !summary) {
    return <PageSkeleton variant="dashboard" />;
  }

  return (
    <main>
      <section className="mx-auto flex w-full max-w-full flex-col px-4 py-8 md:pt-4">
        {error ? (
          <Alert variant="destructive" className="mb-6">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {dashboard && <BuyToday dashboard={dashboard} today={now} />}
        <Card className="rounded-2xl border-border bg-card">
          <CardHeader>
            <div className="flex items-center justify-center gap-1">
              <CardTitle className="text-lg font-semibold uppercase text-center">
                Pagos de tarjetas
              </CardTitle>
              <CyclePeriodHelp
                key={paymentPeriod}
                cycles={cycles}
                month={monthIndex + 1}
                year={analysisYear}
              />
            </div>
          </CardHeader>

          <CardContent>
            {mobile ? (
              <div className="flex flex-col gap-4">
                {picker}
                {payments}
              </div>
            ) : (
              <Tabs value={String(monthIndex)} onValueChange={value => setPaymentPeriod(analysisYear * 12 + Number(value))} className="gap-5">
                <div className="flex flex-wrap items-center gap-3">
                  {picker}
                  <TabsList aria-label={`Meses de ${analysisYear}`} className="max-w-full flex-wrap group-data-horizontal/tabs:h-auto">
                    {MONTH_NAMES.map((name, index) => (
                      <TabsTrigger key={name} value={String(index)} className="h-6 flex-none">
                        {name}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </div>
                {MONTH_NAMES.map((name, index) => (
                  <TabsContent key={name} value={String(index)}>{index === monthIndex && payments}</TabsContent>
                ))}
              </Tabs>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}


function DesktopDeadline({ cycle, today }: { cycle: PaymentCycle; today: Date }) {
  const deadline = getDashboardDeadline(cycle, today);
  if (!deadline) return "–";

  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 align-middle">
        <span className={cn("text-base font-semibold tabular-nums",
          deadline.urgency === "overdue" && "text-destructive",
          deadline.urgency === "soon" && "text-warning",
        )}>{deadline.timing}</span>
        {deadline.showPaidIndicator && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
            <CircleCheck className="size-3.5" aria-hidden="true" />
            Pagado
          </span>
        )}
      </span>
      <time className="mt-1 block text-xs font-normal text-muted-foreground" dateTime={cycle.dueDate.slice(0, 10)}>
        {deadline.dateLabel}
      </time>
    </>
  );
}

function PaymentsTable({ items, today, mobile }: { items: PaymentCycle[]; today: Date; mobile: boolean }) {
  const payments = items.map(cycle => {
    const stored = "displayStatus" in cycle ? cycle : null;
    const payment = getDashboardPayment(cycle, today);
    const source = payment.isStatement
      ? Number(stored?.postCutCreditAmount) > 0 ? "Estado de cuenta menos devoluciones" : "Estado de cuenta"
      : "Estimado";
    return {
      cycle, card: cycle.card, payment, source,
      deadline: mobile
        ? formatPaymentDeadline(cycle.dueDate, today, { includeYear: true }).split(/ (?=\[)/).map((part, index) => (
            <span key={part} className={cn("block", index > 0 && "text-xs font-normal text-muted-foreground")}>{part}</span>
          ))
        : <DesktopDeadline cycle={cycle} today={today} />,
      status: stored?.displayStatus ?? "PROJECTED",
      partial: stored?.paymentStatus === "PARTIALLY_PAID" ? stored.pendingAmount : null,
    };
  });
  const totalCents = payments.reduce((total, { payment }) => total + Math.round(payment.amount * 100), 0);
  const payrollCents = payments.reduce((totals, { cycle, payment }) => {
    totals[getPayrollGroupForDueDate(cycle.dueDate).group as "Q15" | "Q30"] += Math.round(payment.amount * 100);
    return totals;
  }, { Q15: 0, Q30: 0 });

  if (items.length === 0) {
    return (
      <Empty>
        <EmptyDescription>
          No hay ciclos para mostrar. Revisa los períodos en Tarjetas.
        </EmptyDescription>
      </Empty>
    );
  }

  return (
    <div className="@container/payments">
      {payments.some(item => item.status === "PROJECTED") && (
        <p className="mb-3 text-sm text-muted-foreground">
          La proyección usa las fechas habituales de cada tarjeta e incluye cargos registrados, mensualidades y suscripciones.
        </p>
      )}
      <Item variant="muted" size="sm" role="region" aria-label="Resumen de pagos del mes" className="mb-4">
        <ItemContent className="min-w-0">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-3">
            <div className="col-span-2 flex min-w-0 flex-col gap-1 md:col-span-1">
              <dt className="text-xs text-muted-foreground">Total del mes</dt>
              <dd className="break-words text-lg font-semibold tabular-nums">{formatMoney(totalCents / 100)}</dd>
            </div>
            <Separator className="col-span-2 my-1 md:hidden" />
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-2.5 shrink-0 rounded-full bg-cyan-400/70" aria-hidden="true" />
                Nómina Q15
              </dt>
              <dd className="break-words text-sm font-medium tabular-nums">{formatMoney(payrollCents.Q15 / 100)}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-2.5 shrink-0 rounded-full bg-pink-400/70" aria-hidden="true" />
                Nómina Q30
              </dt>
              <dd className="break-words text-sm font-medium tabular-nums">{formatMoney(payrollCents.Q30 / 100)}</dd>
            </div>
          </dl>
        </ItemContent>
      </Item>

      <div className="grid gap-3 md:@2xl/payments:hidden" role="list" aria-label="Pagos de tarjetas del mes">
        {payments.map(({ card, cycle, payment, status, source, partial, deadline }) => (
          <div
            key={cycle.id}
            role="listitem"
            aria-label={`Pago de ${card.name}`}
            className={cn("rounded-xl border border-border bg-background/60 px-4 py-4", getPayrollAccentClass(cycle.dueDate))}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words font-medium">{card.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">Corte: {formatCompactDate(cycle.cutDate, today)}</p>
              </div>
              <Badge variant="outline" className={getStatusBadgeClass(status)}>
                {getStatusLabel(status)}
              </Badge>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Pago del período</dt>
                <dd className="mt-1">
                  <p className="break-words text-xl font-semibold tabular-nums">{formatMoney(payment.amount)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{source}</p>
                  {partial !== null && <p className="mt-1 text-xs text-warning">Pago parcial · Pendiente: {formatMoney(partial)}</p>}
                </dd>
              </div>
              <div className="min-w-0 text-right">
                <dt className="text-xs text-muted-foreground">Límite de pago</dt>
                <dd className="mt-1 text-sm font-semibold">{deadline}</dd>
              </div>
            </dl>
            <PaymentBreakdown cycle={cycle} className="mt-3 min-h-11 w-full" />
          </div>
        ))}
      </div>

      <div className="hidden md:@2xl/payments:block">
        <Table aria-label="Pagos de tarjetas del mes">
          <TableHeader>
            <TableRow>
              <TableHead>Tarjeta</TableHead>
              <TableHead>Pago del período</TableHead>
              <TableHead>Corte</TableHead>
              <TableHead className="rounded-t-lg bg-(--notice-card)/10 px-4 font-semibold text-(--notice-card)">
                <span className="flex items-center gap-2">
                  <CalendarClock className="size-4" aria-hidden="true" />
                  Límite de pago
                </span>
              </TableHead>
              <TableHead className="pl-4">Estado</TableHead>
              <TableHead className="w-px text-center">Desglose</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.map(({ card, cycle, payment, status, source, partial, deadline }) => (
              <TableRow key={cycle.id}>
                <TableCell className={cn("font-medium whitespace-normal wrap-anywhere", getPayrollAccentClass(cycle.dueDate))}>
                  {card.name}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <p className="text-base font-semibold tabular-nums">{formatMoney(payment.amount)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{source}</p>
                  {partial !== null && <p className="mt-1 text-xs text-warning">Pago parcial · Pendiente: {formatMoney(partial)}</p>}
                </TableCell>
                <TableCell className="text-muted-foreground">{formatCompactDate(cycle.cutDate, today)}</TableCell>
                <TableCell className="bg-(--notice-card)/5 px-4">{deadline}</TableCell>
                <TableCell className="pl-4">
                  <Badge variant="outline" className={getStatusBadgeClass(status)}>{getStatusLabel(status)}</Badge>
                </TableCell>
                <TableCell className="text-center">
                  <PaymentBreakdown cycle={cycle} className="min-h-8" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
