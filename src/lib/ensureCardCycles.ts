import { todayInMexico } from "./financialDates";
import { uiFetch } from "./uiClient";

// Cabecera y Tarjetas pueden iniciar juntas. Comparten la preparación hasta
// cambiar de mes en México, cambiar de cuenta o registrar otra tarjeta.
let preparation: { key: string; result: Promise<string> } | undefined;

export function ensureCardCycles(userId: string, force = false): Promise<string> {
  const key = `${userId}:${todayInMexico().slice(0, 7)}`;
  if (!force && preparation?.key === key) return preparation.result;

  const result = uiFetch("/api/card-cycles", {
    method: "POST",
    expectedUserId: userId,
    errorMode: "inline",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "ENSURE_CYCLES" }),
  }).then(() => "").catch(() => {
    // Conservar la lectura de los datos existentes y reintentar al actualizar.
    if (preparation?.result === result) preparation = undefined;
    return "No se pudieron preparar los ciclos de las tarjetas. Se muestran los datos disponibles.";
  });
  preparation = { key, result };
  return result;
}
