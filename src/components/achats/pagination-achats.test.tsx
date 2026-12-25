import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { usePagination, BarrePagination } from "./pagination-achats";

describe("usePagination — pagination client (P1-C)", () => {
  const rows = Array.from({ length: 57 }, (_, i) => i + 1);

  it("découpe en tranches de pageSize et compte les pages", () => {
    const { result } = renderHook(() => usePagination(rows, 25));
    expect(result.current.total).toBe(57);
    expect(result.current.pages).toBe(3);
    expect(result.current.slice).toHaveLength(25);
    expect(result.current.slice[0]).toBe(1);
    expect(result.current.page).toBe(1);
  });

  it("prev/next naviguent et clampent aux bornes", () => {
    const { result } = renderHook(() => usePagination(rows, 25));
    expect(result.current.canPrev).toBe(false);
    act(() => result.current.next());
    expect(result.current.page).toBe(2);
    expect(result.current.slice[0]).toBe(26);
    expect(result.current.canPrev).toBe(true);
    act(() => { result.current.prev(); result.current.prev(); result.current.prev(); });
    expect(result.current.page).toBe(1);
    act(() => result.current.next()); act(() => result.current.next()); act(() => result.current.next());
    expect(result.current.page).toBe(3); // clamp : 57 éléments → 3 pages max
    expect(result.current.canNext).toBe(false);
    expect(result.current.slice).toHaveLength(7);
  });

  it("reset par clé (resetKey) — changement de fiche", () => {
    const { result, rerender } = renderHook(({ k }) => usePagination(rows, 25, k), { initialProps: { k: "a" } });
    act(() => result.current.next());
    expect(result.current.page).toBe(2);
    rerender({ k: "b" });
    expect(result.current.page).toBe(1);
  });

  it("clamp automatique quand les données shrinkent", () => {
    const { result, rerender } = renderHook(({ r }) => usePagination(r, 25), { initialProps: { r: rows } });
    act(() => result.current.next()); act(() => result.current.next());
    expect(result.current.page).toBe(3);
    rerender({ r: rows.slice(0, 3) });
    expect(result.current.page).toBe(1);
    expect(result.current.pages).toBe(1);
  });

  it("liste vide : 1 page, tranche vide", () => {
    const { result } = renderHook(() => usePagination([], 25));
    expect(result.current.pages).toBe(1);
    expect(result.current.slice).toEqual([]);
    expect(result.current.canNext).toBe(false);
  });
});

describe("BarrePagination — navigation accessible (P1-C)", () => {
  const base = { page: 2, pages: 3, total: 57, canPrev: true, canNext: true };

  it("affiche le décompte et l'état page x/y", () => {
    render(<BarrePagination {...base} onPrev={() => {}} onNext={() => {}} />);
    expect(screen.getByRole("navigation", { name: "Pagination" })).toBeInTheDocument();
    expect(screen.getByText("57 élément(s) — page 2/3")).toBeInTheDocument();
  });

  it("boutons branchés et désactivés aux bornes", async () => {
    const user = userEvent.setup();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { rerender } = render(<BarrePagination {...base} canPrev canNext onPrev={onPrev} onNext={onNext} />);
    await user.click(screen.getByRole("button", { name: "← Précédent" }));
    await user.click(screen.getByRole("button", { name: "Suivant →" }));
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    rerender(<BarrePagination {...base} page={1} canPrev={false} canNext onPrev={onPrev} onNext={onNext} />);
    expect(screen.getByRole("button", { name: "← Précédent" })).toBeDisabled();
  });

  it("unité personnalisée", () => {
    render(<BarrePagination {...base} total={10} pages={1} page={1} canPrev={false} canNext={false} unit="facture(s)" onPrev={() => {}} onNext={() => {}} />);
    expect(screen.getByText("10 facture(s) — page 1/1")).toBeInTheDocument();
  });
});
