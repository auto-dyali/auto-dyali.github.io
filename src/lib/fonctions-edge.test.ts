import { describe, expect, it } from "vitest";
import { readFunctionError } from "./fonctions-edge";

describe("readFunctionError", () => {
  it("lit le corps JSON d'une erreur Edge Function (code + message)", async () => {
    const e = {
      message: "Edge Function returned a non-2xx status code",
      context: {
        json: async () => ({ ok: false, code: "weak_password", error: "Le mot de passe doit contenir au moins une majuscule." }),
      },
    };
    const { code, message } = await readFunctionError(e as unknown as never);
    expect(code).toBe("weak_password");
    expect(message).toContain("majuscule");
  });

  it("fallback sur le message de l'erreur JS", async () => {
    const { message } = await readFunctionError(new Error("boom") as never);
    expect(message).toBe("boom");
  });

  it("fallback générique quand aucune information", async () => {
    const { message } = await readFunctionError(undefined as never);
    expect(message).toBe("Action impossible.");
  });

  it("gère un contexte json qui lève", async () => {
    const e = { message: "http error", context: { json: async () => { throw new Error("nope"); } } };
    const { message } = await readFunctionError(e as never);
    expect(message).toBe("http error");
  });
});
