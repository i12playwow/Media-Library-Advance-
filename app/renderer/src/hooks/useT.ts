import { useCallback } from "react";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "./useUiPreferences";

/**
 * Shared translation helper. Every component used to re-declare the same
 * `tr` closure (translate + `{name}` interpolation); this hook is the single
 * implementation. Returns a stable-per-language function so it is safe in
 * dependency arrays and memo comparators.
 */
export function useT(): (key: string, values?: Record<string, string | number>) => string {
  const { uiLanguage } = useUiPreferences();
  return useCallback(
    (key: string, values?: Record<string, string | number>) => {
      let value = t(key, uiLanguage);
      for (const [name, replacement] of Object.entries(values ?? {})) {
        value = value.replaceAll(`{${name}}`, String(replacement));
      }
      return value;
    },
    [uiLanguage]
  );
}
