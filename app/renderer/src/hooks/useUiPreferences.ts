import { createContext, useContext } from "react";
import type { TitleLanguage, UiLanguage } from "../../../shared/contracts";

/** Language + title-language preferences shared through context, so any
 *  component (tiles, overlays, the player) can render the right language
 *  without prop-drilling through the panel tree. Memoized tiles still
 *  re-render on context changes — React bypasses memo for context updates. */
export interface UiPreferencesValue {
  titleLanguage: TitleLanguage;
  uiLanguage: UiLanguage;
  setTitleLanguage: (language: TitleLanguage) => void;
  setUiLanguage: (language: UiLanguage) => void;
}

export const UiPreferencesContext = createContext<UiPreferencesValue>({
  titleLanguage: "original",
  uiLanguage: "en",
  setTitleLanguage: () => {},
  setUiLanguage: () => {}
});

export function useUiPreferences(): UiPreferencesValue {
  return useContext(UiPreferencesContext);
}
