import { useState } from 'react'

// The form is keyed by session (and by question for reflections).
export function useTabDraft(key?: string) {
  const [text, setText] = useState(() => key ? sessionStorage.getItem(key) ?? '' : '')
  function update(value: string) {
    if (key) {
      if (value) sessionStorage.setItem(key, value)
      else sessionStorage.removeItem(key)
    }
    setText(value)
  }
  return [text, update] as const
}
