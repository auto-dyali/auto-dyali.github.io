"use client";

import { createContext, useContext } from "react";

/**
 * État de la barre latérale principale (développée / réduite).
 * Permet aux barres d'outils déportées dans la sidebar (ex. Point de vente)
 * d'afficher le bouton de réduction et de rester synchronisées avec le shell.
 */
export type AppSidebarState = {
  reduite: boolean;
  basculer: () => void;
};

export const AppSidebarContext = createContext<AppSidebarState>({
  reduite: false,
  basculer: () => {},
});

export function useAppSidebar(): AppSidebarState {
  return useContext(AppSidebarContext);
}
