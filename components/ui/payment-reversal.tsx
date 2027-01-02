"use client";
import type { FormEvent } from "react";
export type Payment = {id?:string; source?:"room"|"stay"|"hall";description:string;amount:number};
const input="mt-1 block w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-foreground";
export function PaymentReversal({payments,busy,onSave}:{payments:Payment[];busy:boolean;onSave:(data:object)=>Promise<void>}) {
 const reversible=payments.filter(p=>p.id && p.source);
 if(!reversible.length)return null;
 function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);const selected=reversible.find(p=>p.id===f.get("payment"));if(selected)void onSave({action:"reverse",payment:selected.id,source:selected.source,amount:f.get("amount"),reason:f.get("reason")});}
 return <details className="mt-4 rounded-lg border border-border p-4"><summary className="cursor-pointer font-semibold">Record a payment reversal</summary><p className="mt-2 text-sm text-muted">Use this after money is returned or a recorded payment is corrected. The original payment remains in the history.</p><form onSubmit={submit} className="mt-3 grid gap-3"><label>Original payment<select name="payment" required className={input}>{reversible.map(p=><option key={p.id} value={p.id}>{p.description} — {Number(p.amount).toFixed(2)}</option>)}</select></label><label>Amount reversed<input name="amount" type="number" min="0.01" step="0.01" required className={input}/></label><label>Reason<input name="reason" required maxLength={200} className={input}/></label><button disabled={busy} className="rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">Record reversal</button></form></details>;
}
