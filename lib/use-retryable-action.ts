"use client";
import { useEffect, useRef, useState } from "react";

type Pending = { key: string; url: string; body: string };
const STORAGE = "wardheere.pending-action.v1";
const CHANGED = "wardheere-pending-changed";
function readPending(): Pending | null {
  const raw = localStorage.getItem(STORAGE);
  if (!raw) return null;
  const value = JSON.parse(raw) as Pending;
  if (!value || typeof value.key !== "string" || typeof value.url !== "string" || typeof value.body !== "string") throw new Error("The saved request cannot be read. Contact an administrator before continuing.");
  return value;
}
function changed() { window.dispatchEvent(new Event(CHANGED)); }

// A durable key and exact payload survive reloads and browser restarts until confirmed.
export function useRetryableAction() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const sync = () => { try { setPending(Boolean(readPending())); } catch { setPending(true); } };
    const timer = setTimeout(sync, 0);
    window.addEventListener("storage", sync);
    window.addEventListener(CHANGED, sync);
    return () => { clearTimeout(timer); window.removeEventListener("storage", sync); window.removeEventListener(CHANGED, sync); };
  }, []);

  async function withLock<T>(action: () => Promise<T>): Promise<T> {
    if (inFlight.current) throw new Error("A request is already in progress.");
    if (!navigator.locks) throw new Error("This browser cannot safely coordinate requests. Use a supported browser before continuing.");
    inFlight.current = true;
    try {
      return await navigator.locks.request("wardheere-financial-action", { ifAvailable: true }, async lock => {
        if (!lock) throw new Error("Another tab is processing a request. Wait for it to finish.");
        return action();
      });
    } finally { inFlight.current = false; }
  }

  async function transmit<T>(item: Pending): Promise<T> {
    let response: Response;
    try {
      response = await fetch(item.url, { method:"POST", headers:{"Content-Type":"application/json","Idempotency-Key":item.key}, body:item.body, cache:"no-store" });
    } catch {
      throw new Error("The result is uncertain. Retry the saved request before making another change.");
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (result?.definitive === true) { localStorage.removeItem(STORAGE); changed(); }
      throw new Error(result?.definitive === true ? (result.error || "The request was rejected.") : "The result is uncertain. Sign in if needed, then retry the saved request.");
    }
    if (!result || result.saved !== true) throw new Error("The result is uncertain. Retry the saved request before making another change.");
    localStorage.removeItem(STORAGE);
    changed();
    return result as T;
  }

  async function run<T>(url: string, body: object): Promise<T> {
    return withLock(async () => {
      const encoded = JSON.stringify(body);
      let item = readPending();
      if (item && (item.url !== url || item.body !== encoded)) throw new Error("A previous request has an uncertain result. Retry it before making another change.");
      if (!item) {
        item = { key: crypto.randomUUID(), url, body: encoded };
        localStorage.setItem(STORAGE, JSON.stringify(item));
        changed();
      }
      return transmit<T>(item);
    });
  }

  async function retry<T>(): Promise<{ data:T; url:string }> {
    return withLock(async () => {
      const item = readPending();
      if (!item) { changed(); throw new Error("There is no saved request to retry."); }
      return { data:await transmit<T>(item), url:item.url };
    });
  }
  return { pending, run, retry };
}
