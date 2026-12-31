import { describe, expect, it, beforeEach, beforeAll, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useBarreLaterale,
  useGroupesReplies,
} from "./use-menu-mega-pro";

// jsdom sans URL fournit un localStorage absent : stub en mémoire suffisant
// pour vérifier la persistance réelle des choix.
const memoire = new Map<string, string>();
const stockageLocal = {
  getItem: (cle: string) => (memoire.has(cle) ? memoire.get(cle)! : null),
  setItem: (cle: string, valeur: string) => {
    memoire.set(cle, String(valeur));
  },
  removeItem: (cle: string) => {
    memoire.delete(cle);
  },
  clear: () => {
    memoire.clear();
  },
  key: (index: number) => Array.from(memoire.keys())[index] ?? null,
  get length() {
    return memoire.size;
  },
};

beforeAll(() => {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: stockageLocal,
  });
});

function simulerMedia(requete: string, correspond: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({
      matches: q === requete ? correspond : false,
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

describe("useBarreLaterale — mode développé / réduit persisté", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("démarre développé, bascule vers réduit et persiste le choix", () => {
    const { result, unmount } = renderHook(() =>
      useBarreLaterale({ cleStockage: "test-sidebar" }),
    );
    expect(result.current.reduite).toBe(false);

    act(() => result.current.basculer());
    expect(result.current.reduite).toBe(true);
    expect(window.localStorage.getItem("test-sidebar")).toBe("collapsed");

    act(() => result.current.basculer());
    expect(result.current.reduite).toBe(false);
    expect(window.localStorage.getItem("test-sidebar")).toBe("expanded");

    unmount();
    // Rechargement : le choix persistant est relu.
    window.localStorage.setItem("test-sidebar", "collapsed");
    const remonte = renderHook(() =>
      useBarreLaterale({ cleStockage: "test-sidebar" }),
    );
    expect(remonte.result.current.reduite).toBe(true);
  });

  it("réduit automatiquement après sélection sur desktop uniquement", () => {
    simulerMedia("(min-width: 1024px)", true);
    const { result } = renderHook(() =>
      useBarreLaterale({
        cleStockage: "test-sidebar-auto",
        mediaDesktop: "(min-width: 1024px)",
      }),
    );
    act(() => result.current.reduireApresSelection());
    expect(result.current.reduite).toBe(true);
    expect(window.localStorage.getItem("test-sidebar-auto")).toBe("collapsed");
  });

  it("ne réduit pas après sélection sur mobile / tablette", () => {
    simulerMedia("(min-width: 1024px)", false);
    const { result } = renderHook(() =>
      useBarreLaterale({
        cleStockage: "test-sidebar-mobile",
        mediaDesktop: "(min-width: 1024px)",
      }),
    );
    act(() => result.current.reduireApresSelection());
    expect(result.current.reduite).toBe(false);
    expect(window.localStorage.getItem("test-sidebar-mobile")).toBeNull();
  });
});

describe("useGroupesReplies — groupes repliables persistés", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("replie/déplie un groupe et persiste l'état", () => {
    const { result, unmount } = renderHook(() =>
      useGroupesReplies("test-groupes"),
    );
    expect(result.current.estOuvert("stock-achats")).toBe(true);

    act(() => result.current.basculer("stock-achats"));
    expect(result.current.estOuvert("stock-achats")).toBe(false);
    expect(window.localStorage.getItem("test-groupes")).toBe('["stock-achats"]');

    act(() => result.current.basculer("stock-achats"));
    expect(result.current.estOuvert("stock-achats")).toBe(true);
    expect(window.localStorage.getItem("test-groupes")).toBe("[]");

    act(() => result.current.basculer("ventes"));
    unmount();
    const remonte = renderHook(() => useGroupesReplies("test-groupes"));
    expect(remonte.result.current.estOuvert("ventes")).toBe(false);
    expect(remonte.result.current.estOuvert("stock-achats")).toBe(true);
  });

  it("force l'ouverture du groupe contenant la page active", () => {
    const { result } = renderHook(() => useGroupesReplies("test-groupes-actif"));
    act(() => result.current.basculer("equipe-permissions"));
    expect(result.current.estOuvert("equipe-permissions")).toBe(false);
    expect(result.current.estOuvert("equipe-permissions", true)).toBe(true);
  });

  it("tolère un stockage corrompu sans planter", () => {
    window.localStorage.setItem("test-groupes-corrompu", "not-json");
    const { result } = renderHook(() =>
      useGroupesReplies("test-groupes-corrompu"),
    );
    expect(result.current.estOuvert("ventes")).toBe(true);
  });
});
