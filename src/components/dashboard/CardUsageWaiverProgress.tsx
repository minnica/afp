"use client";
import type { RegularUsage, Usage } from "@/lib/uiTypes";



import CardUsageWaiverBreakdown from "@/components/dashboard/CardUsageWaiverBreakdown";
import { NuTurboUsageRow } from "@/components/dashboard/NuTurboUsage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog } from "@/components/ui/dialog";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Item, ItemActions, ItemContent, ItemGroup, ItemHeader, ItemMedia, ItemSeparator } from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { BreakdownDialogContent } from "@/components/ui/responsive-breakdown";
import { ResponsiveSelect } from "@/components/ui/responsive-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatPaymentDeadline } from "@/lib/cardPaymentPresentation";
import { formatUsageCutDate, sortUsageByCutDate, usageHistoryOptions, usageHistoryPeriod } from "@/lib/cardUsagePresentation";
import { formatMoney } from "@/lib/dashboardPresentation";
import { cn } from "@/lib/utils";
import { ArrowDown01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useId, useMemo, useRef, useState } from "react";

type UsageListProps = { items: Usage[]; today: Date; historical?: boolean; compact?: boolean; onBreakdown: (item: Usage, trigger: HTMLElement) => void };
export function CardUsageWaiverTabs({ inHeader = false }: { inHeader?: boolean }) {
  return (
    <TabsList variant="line" aria-label="Vista de consumo mínimo" data-usage-header-tabs={inHeader || undefined}
      className={cn("h-8 w-fit shrink-0 p-0 group-data-horizontal/tabs:h-8", inHeader ? "self-center" : "self-start")}>
      <TabsTrigger value="current" className="h-8 flex-none px-2 before:absolute before:inset-x-0 before:top-1/2 before:min-h-11 before:-translate-y-1/2 motion-reduce:transition-none">En curso</TabsTrigger>
      <TabsTrigger value="history" className="h-8 flex-none px-2 before:absolute before:inset-x-0 before:top-1/2 before:min-h-11 before:-translate-y-1/2 motion-reduce:transition-none">Historial</TabsTrigger>
    </TabsList>
  );
}

function SubscriptionForecast({ item }: { item: RegularUsage }) {
  const { upcomingCount = 0, upcomingAmount = 0, unconfirmedCount = 0, unconfirmedAmount = 0 } = item.subscriptionForecast || {};
  const upcomingLabel = `${upcomingCount} ${upcomingCount === 1 ? "suscripción prevista" : "suscripciones previstas"} · ${formatMoney(upcomingAmount)}`;
  const unconfirmedLabel = `${unconfirmedCount} ${unconfirmedCount === 1 ? "suscripción por confirmar" : "suscripciones por confirmar"} · ${formatMoney(unconfirmedAmount)}`;
  const state = upcomingCount ? "upcoming" : unconfirmedCount ? "unconfirmed" : "none";

  return (
    <div className="flex flex-wrap gap-1.5" data-usage-subscription-state={state}>
      <Badge variant={state === "none" ? "warning" : "secondary"} className="h-auto max-w-full whitespace-normal py-1 text-left text-xs leading-4">
        {upcomingCount ? upcomingLabel : unconfirmedCount ? unconfirmedLabel : "Sin suscripciones previstas"}
      </Badge>
      {upcomingCount > 0 && unconfirmedCount > 0 ? (
        <Badge variant="outline" className="h-auto max-w-full whitespace-normal py-1 text-left text-xs leading-4">{unconfirmedLabel}</Badge>
      ) : null}
    </div>
  );
}

function MobileCurrentUsageList({ items, today, onBreakdown }: UsageListProps) {
  const listId = useId();
  return (
    <ItemGroup className="gap-3" data-usage-current-list>
      {items.map((item) => {
        if (item.requirementType === "PURCHASE_FREQUENCY") return <NuTurboUsageRow key={item.card.id} item={item} today={today} mobile onBreakdown={onBreakdown} />;
        const hasCycle = Boolean(item.selectedCycle);
        const needsReview = item.confirmationPending || item.periodSelectionPending;
        const descriptionId = `${listId}-${item.selectedCycle?.id || item.card.id}`;
        const content = (
          <ItemContent id={descriptionId} className="min-w-0 gap-2.5">
            <ItemHeader className="items-start">
              <p className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{item.card.name}</p>
              <ItemActions className="shrink-0 gap-1">
                {!hasCycle ? <Badge variant="outline">Sin período</Badge>
                  : needsReview ? <Badge variant="warning">{item.periodSelectionPending ? "Revisar fechas" : "Por revisar"}</Badge>
                  : item.isExempt ? <Badge variant="secondary">Meta alcanzada</Badge>
                  : <p className="text-right text-sm font-semibold tabular-nums">Faltan {formatMoney(item.remainingAmount)}</p>}
                {hasCycle ? <ItemMedia variant="icon"><HugeiconsIcon icon={ArrowRight01Icon} aria-hidden="true" /></ItemMedia> : null}
              </ItemActions>
            </ItemHeader>
            {hasCycle ? (
              <>
                {!item.isExempt ? <SubscriptionForecast item={item} /> : null}
                <p className="text-sm font-normal">Corte: {formatPaymentDeadline(item.selectedCycle!.cutDate, today, { includeDate: false })}</p>
                {!needsReview ? (
                  <Progress
                    value={Math.max(0, Math.min(Number(item.progress || 0), 100))}
                    aria-label={`Consumo registrado de ${item.card.name}`}
                    aria-valuetext={`${formatMoney(item.eligibleSpend)} de ${formatMoney(item.minimumAmount)}`}
                    className="[&_[data-slot=progress-indicator]]:motion-reduce:transition-none"
                  />
                ) : null}
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatMoney(item.eligibleSpend)} de {formatMoney(item.minimumAmount)} registrados
                </p>
                {item.isExempt ? <p className="text-xs text-muted-foreground">Según lo registrado en AFP.</p> : null}
              </>
            ) : <p className="text-xs text-muted-foreground">Revisa sus ciclos en Tarjetas.</p>}
          </ItemContent>
        );
        return (
          <div key={item.selectedCycle?.id || item.card.id} role="listitem" data-usage-card={item.card.id}>
            {hasCycle ? (
              <Item asChild variant="outline" className="min-h-11 rounded-lg p-3 hover:bg-muted/50 motion-reduce:transition-none">
                <button type="button" className="text-left" aria-label={`Ver desglose de ${item.card.name}`} aria-describedby={descriptionId} onClick={(event) => onBreakdown(item, event.currentTarget)}>
                  {content}
                </button>
              </Item>
            ) : <Item variant="outline" className="rounded-lg p-3">{content}</Item>}
          </div>
        );
      })}
    </ItemGroup>
  );
}

function UsageList({ items, today, historical = false, compact = false, onBreakdown }: UsageListProps) {
  const listId = useId();
  return (
    <ItemGroup className="gap-0">
      {items.map((item, index) => {
        if (item.requirementType === "PURCHASE_FREQUENCY") return (
          <div key={item.card.id}>
            <NuTurboUsageRow item={item} today={today} onBreakdown={onBreakdown} />
            {index < items.length - 1 ? <ItemSeparator className="my-0" /> : null}
          </div>
        );
        const needsReview = item.confirmationPending || item.periodSelectionPending;
        const missedGoal = historical && item.status === "NOT_MET" && !needsReview
          && !item.isExempt && Number(item.remainingAmount) > 0;
        const summary = item.periodSelectionPending ? "Revisar fechas"
          : item.confirmationPending ? "Por revisar"
          : item.isExempt ? "Meta alcanzada"
          : historical && item.status === "UNCONFIRMED" ? "Por confirmar"
          : `${historical ? "Faltaron" : "Faltan"} ${formatMoney(item.remainingAmount)}`;
        const relativeCut = compact && !historical && Boolean(item.selectedCycle);
        const cutText = relativeCut
          ? `Corte: ${formatPaymentDeadline(item.selectedCycle!.cutDate, today, { includePreposition: true })}`
          : formatUsageCutDate(item, today, historical);
        const [cutTiming, cutDateLabel] = cutText.split(/ (?=\[)/);
        const content = (
          <ItemContent id={`${listId}-${item.selectedCycle?.id || item.card.id}`} className="min-w-0 gap-2">
            <ItemHeader className="items-start">
              <p className="min-w-0 break-words text-sm font-medium">{item.card.name}</p>
              {item.selectedCycle ? (
                <p className={cn("max-w-[60%] shrink-0 break-words text-right text-sm font-semibold tabular-nums", needsReview && "text-destructive")}>
                  {summary}
                </p>
              ) : null}
            </ItemHeader>
            {!historical && item.selectedCycle && !item.isExempt ? <SubscriptionForecast item={item} /> : null}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className={cn("text-xs text-muted-foreground", relativeCut && "text-sm text-foreground")}>
                {relativeCut ? (
                  <>{cutTiming}{cutDateLabel ? <> <span className="whitespace-nowrap">{cutDateLabel}</span></> : null}</>
                ) : cutText}
              </p>
              {missedGoal ? <Badge variant="warning" data-usage-missed-goal>Posible comisión</Badge> : null}
            </div>
            {item.selectedCycle ? (
              <>
                <Progress
                  value={Math.max(0, Math.min(Number(item.progress || 0), 100))}
                  aria-label={`Consumo registrado de ${item.card.name}`}
                  aria-valuetext={`${formatMoney(item.eligibleSpend)} de ${formatMoney(item.minimumAmount)}`}
                  className="[&_[data-slot=progress-indicator]]:motion-reduce:transition-none"
                />
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatMoney(item.eligibleSpend)} de {formatMoney(item.minimumAmount)} registrados
                </p>
                {item.isExempt ? <p className="text-xs text-muted-foreground">Según lo registrado en AFP.</p> : null}
                {needsReview ? (
                  <p className="text-xs text-destructive">{item.periodSelectionPending ? "Hay períodos superpuestos." : "Hay importes distintos al estado."}</p>
                ) : null}
                {!compact && Number(item.projectedAmount) > 0 ? (
                  <p className="text-xs text-muted-foreground tabular-nums">{formatMoney(item.projectedAmount)} {item.confirmationPending ? "fuera del avance; ver desglose" : "previstos"}</p>
                ) : null}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Revisa sus ciclos en Tarjetas.</p>
            )}
          </ItemContent>
        );
        return (
          <div key={item.selectedCycle?.id || item.card.id} role="listitem" data-usage-card={item.card.id}>
            {item.selectedCycle ? (
              <Item asChild className="min-h-11 px-0 py-3 hover:bg-muted/50 motion-reduce:transition-none">
                <button type="button" className="text-left" aria-label={`Ver desglose de ${item.card.name}`} aria-describedby={`${listId}-${item.selectedCycle.id}`} onClick={(event) => onBreakdown(item, event.currentTarget)}>
                  {content}
                  <ItemMedia variant="icon" className="self-center"><HugeiconsIcon icon={ArrowRight01Icon} aria-hidden="true" /></ItemMedia>
                </button>
              </Item>
            ) : <Item className="px-0 py-3">{content}</Item>}
            {index < items.length - 1 ? <ItemSeparator className="my-0" /> : null}
          </div>
        );
      })}
    </ItemGroup>
  );
}

export default function CardUsageWaiverProgress({
  currentItems = [], historyItems = [], today, inDialog = false, externalTabs = false,
  historyPeriod: controlledPeriod, onHistoryPeriodChange,
}: { currentItems?: Usage[]; historyItems?: RegularUsage[]; today: Date; inDialog?: boolean; externalTabs?: boolean; historyPeriod?: string; onHistoryPeriodChange?: (period: string) => void }) {
  const breakdownTriggerRef = useRef<HTMLElement | null>(null);
  const mobile = useIsMobile();
  const [selectedItem, setSelectedItem] = useState<Usage | null>(null);
  const [localPeriod, setLocalPeriod] = useState("");
  const historyPeriod = controlledPeriod ?? localPeriod;
  const setHistoryPeriod = onHistoryPeriodChange ?? setLocalPeriod;
  const periodId = useId();
  const current = useMemo(() => sortUsageByCutDate(currentItems), [currentItems]);
  const historyOptions = useMemo(() => usageHistoryOptions(historyItems), [historyItems]);
  const selectedPeriod = historyOptions.some((option) => option.value === historyPeriod)
    ? historyPeriod : historyOptions[0]?.value || "";
  const history = useMemo(() => sortUsageByCutDate(historyItems.filter((item) => usageHistoryPeriod(item) === selectedPeriod)), [historyItems, selectedPeriod]);
  const pending = current.filter((item) => (item.selectedCycle || item.requirementType === "PURCHASE_FREQUENCY") && !item.isExempt);
  const missing = current.filter((item) => !item.selectedCycle && item.requirementType !== "PURCHASE_FREQUENCY");
  const completed = current.filter((item) => (item.selectedCycle || item.requirementType === "PURCHASE_FREQUENCY") && item.isExempt);
  const onBreakdown = (item: Usage, trigger: HTMLElement) => {
    breakdownTriggerRef.current = trigger;
    setSelectedItem(item);
  };
  const compact = inDialog && mobile;
  const listProps = { today, onBreakdown, compact };
  const CurrentList = compact ? MobileCurrentUsageList : UsageList;
  const panels = (
    <>
      <TabsContent value="current" className="flex min-w-0 flex-col gap-3 data-[state=inactive]:hidden">
        {pending.some((item) => item.subscriptionForecast?.upcomingCount || item.subscriptionForecast?.unconfirmedCount) ? (
          <p className="text-xs text-muted-foreground">Las suscripciones previstas cuentan cuando se registra el cargo.</p>
        ) : null}
        {pending.length ? <CurrentList items={pending} {...listProps} /> : current.length === completed.length && completed.length ? (
          <Empty className="px-0 py-4"><EmptyDescription>Todas tus metas en curso están alcanzadas.</EmptyDescription></Empty>
        ) : null}
        {missing.length ? <CurrentList items={missing} {...listProps} /> : null}
        {completed.length ? (
          <Collapsible className="flex flex-col gap-2">
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" className="group h-11 w-full justify-between px-0 motion-reduce:transition-none">
                Meta alcanzada ({completed.length})
                <HugeiconsIcon icon={ArrowDown01Icon} data-icon="inline-end" aria-hidden="true" className="transition-transform duration-200 group-aria-expanded:rotate-180 motion-reduce:transition-none" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent><CurrentList items={completed} {...listProps} /></CollapsibleContent>
          </Collapsible>
        ) : null}
        {!current.length ? <Empty><EmptyDescription>No tienes tarjetas con consumo mínimo configurado.</EmptyDescription></Empty> : null}
      </TabsContent>
      <TabsContent value="history" className="flex min-w-0 flex-col gap-3 data-[state=inactive]:hidden">
        {historyOptions.length ? (
          <>
            <FieldGroup>
              <Field className="max-w-[200px]">
                <FieldLabel htmlFor={periodId} className="sr-only">Mes de corte del historial</FieldLabel>
                <ResponsiveSelect id={periodId} value={selectedPeriod} onValueChange={setHistoryPeriod} options={historyOptions} aria-label="Mes de corte del historial" title="Mes de corte del historial" />
              </Field>
            </FieldGroup>
            <UsageList items={history} historical {...listProps} />
          </>
        ) : <Empty><EmptyDescription>No hay cortes terminados para consultar.</EmptyDescription></Empty>}
      </TabsContent>
    </>
  );
  const content = externalTabs ? panels : (
    <Tabs defaultValue="current" className="min-w-0 gap-4">
      <CardUsageWaiverTabs />
      {panels}
    </Tabs>
  );
  const breakdown = (
    <Dialog open={Boolean(selectedItem)} onOpenChange={(open) => { if (!open) setSelectedItem(null); }}>
      {selectedItem ? (
        <BreakdownDialogContent
          data-usage-breakdown-dialog title={`Desglose — ${selectedItem.card.name}`}
          onCloseAutoFocus={(event) => {
            if (breakdownTriggerRef.current?.isConnected) {
              event.preventDefault();
              breakdownTriggerRef.current.focus({ preventScroll: true });
            }
          }}
        >
          <CardUsageWaiverBreakdown item={selectedItem} />
        </BreakdownDialogContent>
      ) : null}
    </Dialog>
  );
  if (inDialog) return <div data-usage-waivers className="min-w-0">{content}{breakdown}</div>;
  return (
    <Card data-usage-waivers>
      <CardHeader><CardTitle>Consumo mínimo</CardTitle></CardHeader>
      <CardContent>{content}</CardContent>
      {breakdown}
    </Card>
  );
}
