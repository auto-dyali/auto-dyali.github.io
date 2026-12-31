/**
 * AUTO DYALI — Lecture des erreurs retournées par une Edge Function.
 *
 * `supabase.functions.invoke` remonte les erreurs HTTP via `error`
 * (objet avec `context.json()` permettant de lire le corps JSON renvoyé
 * par la fonction). Ce helper normalise ce format pour les pages.
 */

export type ErreurFonction = {
  code?: string;
  message: string;
};

export async function readFunctionError(error: unknown): Promise<ErreurFonction> {
  const e = error as { message?: string; context?: { json?: () => Promise<unknown> } } | null;
  let body: Record<string, unknown> | null = null;
  try {
    body = ((await e?.context?.json?.()) ?? null) as Record<string, unknown> | null;
  } catch {
    body = null;
  }
  return {
    code: typeof body?.code === "string" ? body.code : undefined,
    message:
      (typeof body?.error === "string" && body.error) ||
      e?.message ||
      "Action impossible.",
  };
}
