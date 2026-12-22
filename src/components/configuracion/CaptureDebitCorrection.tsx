"use client";
import type { CaptureDetail } from "@/lib/uiTypes";
import type { ExpenseWithdrawalSource } from "@/lib/expenseWithdrawal";
import { errorMessage } from "@/lib/uiTypes";

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ResponsiveSelect } from '@/components/ui/responsive-select';
import { Spinner } from '@/components/ui/spinner';
import { uiFetch as apiFetch } from "@/lib/uiClient";
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { moneyInputSchema } from '@/lib/financialValidation';

const correctionKind = z.enum(['WITHDRAWAL', 'TRANSFER', 'CARD_PAYMENT']);
const formatMoney = (amount: string | number) => Number(amount).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

type CorrectionProps = {
  accounts: { id: string; name: string; kind: string }[];
  userId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSaved: () => Promise<void>;
  onCancel: () => void;
} & ({ detail: CaptureDetail; withdrawal?: never } | { withdrawal: ExpenseWithdrawalSource; detail?: never });

export default function CaptureDebitCorrection({ detail, withdrawal, accounts, userId, busy, setBusy, onSaved, onCancel }: CorrectionProps) {
  const [error, setError] = useState('');
  const source = withdrawal ?? detail.moneyDetail!.posting!.snapshot;
  const total = Number(source.amount), money = formatMoney(total);
  const cashAccounts = accounts.filter(a => a.kind === 'CASH' && a.id !== source.fromAccountId);
  const validCash = (value: string) => moneyInputSchema.safeParse(value).success && Number(value) > 0 && Number(value) <= total;
  const schema = z.object({ kind: correctionKind, destination: z.string().min(1, 'Selecciona la cuenta o el corte de destino.'), cashAmount: z.string() }).superRefine((values, ctx) => {
    if (values.kind === 'WITHDRAWAL' && !validCash(values.cashAmount)) ctx.addIssue({ code: 'custom', path: ['cashAmount'], message: `Indica el efectivo recibido entre $0.01 y ${money}, con hasta dos decimales.` });
  });
  const form = useForm<z.input<typeof schema>>({ resolver: zodResolver(schema), defaultValues: {
    kind: 'WITHDRAWAL', destination: withdrawal && cashAccounts.length === 1 ? cashAccounts[0]!.id : '', cashAmount: String(source.amount),
  } });
  const [kind, destination, cashAmount] = useWatch({ control: form.control, name: ['kind', 'destination', 'cashAmount'] });
  const cashError = form.formState.errors.cashAmount, destinationError = form.formState.errors.destination;
  const options = kind === 'TRANSFER'
    ? accounts.filter(a => a.id !== source.fromAccountId).map(a => ({ value: a.id, label: a.name }))
    : kind === 'WITHDRAWAL' ? cashAccounts.map(a => ({ value: a.id, label: a.name }))
      : (detail?.moneyDetail?.cycles || []).map(c => ({ value: c.id, label: `${c.card.name} · ${String(c.month).padStart(2, '0')}/${c.year}` }));
  const cashDestination = cashAccounts.find(a => a.id === destination);
  const commission = (Math.round(total * 100) - Math.round(Number(cashAmount) * 100)) / 100;
  async function save(values: z.input<typeof schema>) {
    setBusy(true); setError('');
    let saved = false;
    try {
      await apiFetch('/api/captures/movements', { method: 'PATCH', expectedUserId: userId, errorMode: 'inline', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        ...(withdrawal ? { id: withdrawal.movementId, expenseId: withdrawal.expenseId, expectedExpenseUpdatedAt: withdrawal.expectedExpenseUpdatedAt } : { id: detail.movement.id }),
        action: 'correctDebitType',
        correction: { kind: values.kind, ...(values.kind === 'TRANSFER' ? { toAccountId: values.destination } : values.kind === 'CARD_PAYMENT' ? { cycleId: values.destination } : { cashAccountId: values.destination, cashAmount: values.cashAmount }) },
      }) });
      saved = true;
      await onSaved();
    } catch (e) { setError(saved ? 'La corrección se guardó, pero no se pudo actualizar la vista. Cierra y vuelve a abrir el movimiento.' : errorMessage(e)); } finally { setBusy(false); }
  }
  return <form noValidate className={withdrawal ? 'flex min-w-0 flex-col gap-5' : 'flex flex-col gap-4 rounded-lg border p-4'} onSubmit={form.handleSubmit(save)}>
    {!withdrawal && <h3 className="text-sm font-semibold">Cambiar tipo de movimiento</h3>}
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    <FieldGroup>
      {!withdrawal && <Field><FieldLabel htmlFor="debit-correction-kind">Qué hiciste</FieldLabel><ResponsiveSelect id="debit-correction-kind" className="min-h-11" value={kind} onValueChange={v => { form.setValue('kind', correctionKind.parse(v)); form.setValue('destination', ''); form.clearErrors(); setError(''); }} disabled={busy} options={[{ value: 'WITHDRAWAL', label: 'Retiro de efectivo' }, { value: 'TRANSFER', label: 'Transferencia entre mis cuentas' }, { value: 'CARD_PAYMENT', label: 'Pago de tarjeta de crédito' }]} /></Field>}
      <Field data-invalid={Boolean(destinationError)}><FieldLabel htmlFor="debit-correction-destination">{kind === 'WITHDRAWAL' ? 'Cuenta que recibe el efectivo' : kind === 'TRANSFER' ? 'Mi cuenta de destino' : 'Tarjeta y corte que pagaste'}</FieldLabel><ResponsiveSelect id="debit-correction-destination" className="min-h-11" value={destination} onValueChange={v => form.setValue('destination', v, { shouldValidate: true })} disabled={busy} options={options} aria-invalid={Boolean(destinationError)} />{!options.length && <FieldDescription>{kind === 'WITHDRAWAL' ? 'Agrega una cuenta de tipo Efectivo desde Mi dinero para recibir el retiro.' : kind === 'TRANSFER' ? 'Agrega otra cuenta desde Mi dinero para transferir entre tus cuentas.' : 'No hay cortes con saldo pendiente. Revisa el estado de cuenta en Tarjetas.'}</FieldDescription>}{destinationError && <FieldError errors={[destinationError]} />}</Field>
      {kind === 'WITHDRAWAL' && <Field data-invalid={Boolean(cashError)}>
        <FieldLabel htmlFor="debit-correction-cash">Efectivo recibido</FieldLabel>
        <Input id="debit-correction-cash" className="min-h-11" type="number" formatNumber min="0.01" max={total} step="0.01"
          disabled={busy} aria-invalid={Boolean(cashError)} aria-describedby={cashError ? 'debit-cash-error' : 'debit-cash-help'}
          value={cashAmount} onChange={e => form.setValue('cashAmount', e.target.value, { shouldValidate: true })} />
        <FieldDescription id="debit-cash-help">Si el cargo incluye comisión, escribe solo el efectivo que recibiste.</FieldDescription>
        {cashError && <FieldError id="debit-cash-error" errors={[cashError]} />}
      </Field>}
    </FieldGroup>
    {kind === 'WITHDRAWAL' ? <div className="grid gap-2 rounded-lg border bg-muted/40 p-3 text-sm" role="status">
      {cashDestination && validCash(cashAmount) && <>
        <div className="flex flex-wrap justify-between gap-x-3 font-medium">
          <span className="wrap-anywhere">{cashDestination.name}</span>
          <span className="text-success tabular-nums">+{formatMoney(cashAmount)}</span>
        </div>
        <div className="flex flex-wrap justify-between gap-x-3"><span>Comisión</span><span className="tabular-nums">{formatMoney(commission)}</span></div>
      </>}
      <p className="text-xs text-muted-foreground">El retiro sustituirá al gasto. Se conservará un solo cargo de {money} en {source.fromName}.</p>
    </div> : <Alert><AlertDescription>El gasto de {money} se sustituirá. {kind === 'TRANSFER' ? 'Se sumará el mismo importe a tu cuenta de destino.' : 'Se aplicará como abono al corte de la tarjeta que elijas.'} Se conservará un solo cargo de {money} en {source.fromName}.</AlertDescription></Alert>}
    <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
      <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={onCancel}>{withdrawal ? 'Volver al gasto' : 'Conservar gasto'}</Button>
      <Button type="submit" className="min-h-11" disabled={busy || !destination || !options.some(option => option.value === destination)}>{busy && <Spinner />}{withdrawal ? 'Confirmar retiro' : 'Sustituir gasto'}</Button>
    </div>
  </form>;
}
