"use client";

import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Spinner } from "@/components/ui/spinner";
import { formatMoney } from "@/lib/dashboardPresentation";
import type { ExpenseWithdrawalSource } from "@/lib/expenseWithdrawal";
import { uiFetch } from "@/lib/uiClient";
import { errorMessage, type NamedRecord } from "@/lib/uiTypes";

type Props = {
  source: ExpenseWithdrawalSource;
  userId: string;
  people: NamedRecord[];
  busy: boolean;
  setBusy: (value: boolean) => void;
  onCancel: () => void;
  onSaved: () => Promise<void>;
};

export default function ExpenseLoanForm({ source, userId, people, busy, setBusy, onCancel, onSaved }: Props) {
  const [personId, setPersonId] = useState(people.length ? "" : "NEW");
  const [name, setName] = useState("");
  const [concept, setConcept] = useState("Préstamo");
  const [error, setError] = useState("");
  const creating = personId === "NEW";
  const borrower = creating ? name.trim() : people.find(person => person.id === personId)?.name;
  const amount = formatMoney(Number(source.amount));

  async function save() {
    if (!borrower || !concept.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await uiFetch("/api/captures/movements", {
        method: "PATCH", expectedUserId: userId, errorMode: "inline",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "correctDebitType", id: source.movementId, expenseId: source.expenseId,
          expectedExpenseUpdatedAt: source.expectedExpenseUpdatedAt,
          correction: { kind: "LOAN", concept: concept.trim(), ...(creating ? { newPersonName: borrower } : { personId }) },
        }),
      });
      await onSaved();
    } catch (cause) {
      setError(errorMessage(cause) || "No se pudo registrar el préstamo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex min-w-0 flex-col gap-5" onSubmit={event => { event.preventDefault(); void save(); }}>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {people.length > 0 && <Field>
        <FieldLabel htmlFor="loan-person">¿A quién le prestaste?</FieldLabel>
        <SearchableSelect id="loan-person" title="¿A quién le prestaste?" placeholder="Selecciona una persona"
          searchPlaceholder="Buscar persona…" className="min-h-11" disabled={busy} value={personId}
          onValueChange={value => { setPersonId(value); setError(""); }}
          options={[{ value: "NEW", label: "Agregar persona", pinned: true },
            ...people.map(person => ({ value: person.id, label: person.name }))]} />
      </Field>}
      {creating && <Field>
        <FieldLabel htmlFor="loan-name">Nombre de la persona</FieldLabel>
        <Input id="loan-name" className="min-h-11" disabled={busy} required maxLength={120} value={name}
          onChange={event => { setName(event.target.value); setError(""); }} />
      </Field>}
      <Field>
        <FieldLabel htmlFor="loan-concept">Concepto</FieldLabel>
        <Input id="loan-concept" className="min-h-11" disabled={busy} required maxLength={200} value={concept}
          onChange={event => setConcept(event.target.value)} />
      </Field>
      <div className="grid gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
        <div className="flex flex-wrap justify-between gap-2 font-medium">
          <span className="wrap-anywhere">{borrower ? `Por cobrar a ${borrower}` : "Por cobrar"}</span>
          <span className="text-success tabular-nums">{amount}</span>
        </div>
        <p className="text-xs text-muted-foreground">Se conservará un solo cargo en {source.fromName} y se excluirá de tu gasto personal. Podrás registrar abonos en Cuentas por cobrar.</p>
      </div>
      <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
        <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={onCancel}>Volver al gasto</Button>
        <Button type="submit" className="min-h-11" disabled={busy || !borrower || !concept.trim()}>
          {busy && <Spinner />}Confirmar préstamo
        </Button>
      </div>
    </form>
  );
}
