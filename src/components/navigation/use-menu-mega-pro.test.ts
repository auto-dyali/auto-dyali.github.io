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

  it("ne réduit pas après sélection par défaut (Toujours développé)", () => {
    simulerMedia("(min-width: 1024px)", true);
    const { result } = renderHook(() =>
      useBarreLaterale({
        cleStockage: "test-sidebar-defaut",
        mediaDesktop: "(min-width: 1024px)",
      }),
    );
    expect(result.current.autoReduction).toBe(false);
    act(() => result.current.reduireApresSelection());
    expect(result.current.reduite).toBe(false);
    expect(window.localStorage.getItem("test-sidebar-defaut")).toBeNull();
  });

  it("réduit automatiquement après sélection sur desktop si préférence activée", () => {
    simulerMedia("(min-width: 1024px)", true);
    const { result } = renderHook(() =>
      useBarreLaterale({
        cleStockage: "test-sidebar-auto",
        mediaDesktop: "(min-width: 1024px)",
      }),
    );
    act(() => result.current.choisirAutoReduction(true));
    expect(result.current.autoReduction).toBe(true);
    expect(window.localStorage.getItem("test-sidebar-auto-auto-reduce")).toBe("1");
    act(() => result.current.reduireApresSelection());
    expect(result.current.reduite).toBe(true);
    expect(window.localStorage.getItem("test-sidebar-auto")).toBe("collapsed");
  });

  it("persiste la préférence entre reconstructions", () => {
    simulerMedia("(min-width: 1024px)", true);
    const { result, unmount } = renderHook(() =>
      useBarreLaterale({
        cleStockage: "test-sidebar-persist",
        mediaDesktop: "(min-width: 1024px)",
      }),
    );
    act(() => result.current.choisirAutoReduction(true));
    unmount();
    const remonte = renderHook(() =>
      useBarreLaterale({
        cleStockage: "test-sidebar-persist",
        mediaDesktop: "(min-width: 1024px)",
      }),
    );
    expect(remonte.result.current.autoReduction).toBe(true);
  });

  it("garde les préférences par espace indépendantes", () => {
    simulerMedia("(min-width: 1024px)", true);
    const { result: espaces } = renderHook(() => ({
      pro: useBarreLaterale({ cleStockage: "espace-pro" }),
      employe: useBarreLaterale({ cleStockage: "espace-employe" }),
    }));
    act(() => espaces.current.pro.choisirAutoReduction(true));
    expect(espaces.current.pro.autoReduction).toBe(true);
    expect(espaces.current.employe.autoReduction).toBe(false);
    act(() => espaces.current.employe.choisirAutoReduction(true));
    expect(espaces.current.employe.autoReduction).toBe(true);
    expect(espaces.current.pro.autoReduction).toBe(true);
  });

  it("ne réduit pas après sélection sur mobile / tablette même si activée", () => {
    simulerMedia("(min-width: 1024px)", false);
    const { result } = renderHook(() =>
      useBarreLaterale({
        cleStockage: "test-sidebar-mobile",
        mediaDesktop: "(min-width: 1024px)",
      }),
    );
    act(() => result.current.choisirAutoReduction(true));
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
    expect(result.current.estOuvert("activite")).toBe(true);

    act(() => result.current.basculer("activite"));
    expect(result.current.estOuvert("activite")).toBe(false);
    expect(window.localStorage.getItem("test-groupes")).toBe('["activite"]');

    act(() => result.current.basculer("activite"));
    expect(result.current.estOuvert("activite")).toBe(true);
    expect(window.localStorage.getItem("test-groupes")).toBe("[]");

    act(() => result.current.basculer("finances"));
    unmount();
    const remonte = renderHook(() => useGroupesReplies("test-groupes"));
    expect(remonte.result.current.estOuvert("finances")).toBe(false);
    expect(remonte.result.current.estOuvert("activite")).toBe(true);
  });

  it("force l'ouverture du groupe contenant la page active", () => {
    const { result } = renderHook(() => useGroupesReplies("test-groupes-actif"));
    act(() => result.current.basculer("configuration"));
    expect(result.current.estOuvert("configuration")).toBe(false);
    expect(result.current.estOuvert("configuration", true)).toBe(true);
  });

  it("tolère un stockage corrompu sans planter", () => {
    window.localStorage.setItem("test-groupes-corrompu", "not-json");
    const { result } = renderHook(() =>
      useGroupesReplies("test-groupes-corrompu"),
    );
    expect(result.current.estOuvert("finances")).toBe(true);
  });
});
