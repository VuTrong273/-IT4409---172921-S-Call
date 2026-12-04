import { useSyncExternalStore } from 'react';

const storageKey = 's-call-language';
const listeners = new Set();
let language = 'vi';

try { language = localStorage.getItem(storageKey) === 'en' ? 'en' : 'vi'; } catch { /* Storage unavailable. */ }

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setLanguage(value) {
  if (value === language) return;
  language = value;
  try { localStorage.setItem(storageKey, value); } catch { /* Keep the selection in memory. */ }
  listeners.forEach((listener) => listener());
}

export function getLanguage() {
  return language;
}

export function useLanguage() {
  return { language: useSyncExternalStore(subscribe, getLanguage), setLanguage };
}
