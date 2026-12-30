import { $ } from "./dom.mjs";

export function restorePreference(id, key = id) {
  const control = $(id);

  try {
    const saved = localStorage.getItem("codex-usage." + key);

    if ([...control.options].some((option) => option.value === saved)) {
      control.value = saved;
    }
  } catch {}
}

export function savePreference(id, key = id) {
  try {
    localStorage.setItem("codex-usage." + key, $(id).value);
  } catch {}
}
