"use client";
import { HALLS } from "@/lib/halls";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/portal-api";
import { useRetryableAction } from "@/lib/use-retryable-action";
import { HallReservations, type HallReservation } from "./hall-reservations";
import { PaymentReversal, type Payment } from "./payment-reversal";

type Booking = { id: string; reference: string; status: string };
type Bill = { reference: string; status: string; total: number; paid: number; balance: number; deposit_collected: number; deposit_refunded: number; deposit_deducted: number; deposit_held: number; items: { category: string; description: string; amount: number }[]; payments: Payment[]; halls: HallReservation[]; entitlements: { month_start: string; description: string }[]; settings: { currency: string | null; deposit_required: number; deposit_refund_conditions: string; hospitality_description: string } };
const input = "mt-1 block w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-foreground";
const button = "rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50";
const panel = "min-w-0 rounded-xl border border-border bg-surface p-5";
export function WardheereFolio({ admin = false, initialId = "" }: { admin?: boolean; initialId?: string }) {
  const retryable = useRetryableAction();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [id, setId] = useState(initialId);
  const [bill, setBill] = useState<Bill | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [hallStart, setHallStart] = useState("");
  const [hallEnd, setHallEnd] = useState("");
  const [hallRate, setHallRate] = useState("");
  const [monthly, setMonthly] = useState(false);
  useEffect(() => {
    api<{bookings: Booking[]}>("/api/staff/bookings?page=1").then(data => setBookings(data.bookings)).catch(e => setMessage(errorMessage(e)));
  }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    api<{ bill: Bill }>(`/api/staff/folio/${id}`).then(data => { if (active) { setBill(data.bill); setMessage(""); } }).catch(e => { if (active) { setBill(null); setMessage(errorMessage(e)); } });
    return () => { active = false; };
  }, [id, version]);
  async function send(body: object) {
    setBusy(true); setMessage("");
    try { await retryable.run(`/api/staff/folio/${id}`, body); setMessage("Saved."); setVersion(n => n + 1); }
    catch (e) { setMessage(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function retryPending() { setBusy(true); try { await retryable.retry(); setMessage("Saved. The previous request has been confirmed."); setVersion(n => n + 1); } catch(e) { setMessage(errorMessage(e)); } finally { setBusy(false); } }
  const money = (value: number) => `${bill?.settings.currency || ""} ${Number(value).toFixed(2)}`.trim();
  function entry(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); void send({ action:"entry",kind:f.get("kind"),amount:f.get("amount"),description:f.get("description") || "" }); }
  function deduction(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); void send({action:"deduct",kind:f.get("kind"),amount:f.get("amount"),reason:f.get("reason")}); }
  const hallHours = (Date.parse(`${hallEnd}:00+03:00`) - Date.parse(`${hallStart}:00+03:00`)) / 3600000;
  const hallTotal = monthly ? Number(hallRate) : Math.round(hallHours * Number(hallRate) * 100) / 100;
  function hall(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); if (!Number.isFinite(hallTotal) || hallHours <= 0 || !hallRate) { setMessage("Enter a valid start time, end time and rate."); return; } void send({action:"hall",hall:f.get("hall"),event:f.get("event"),start:`${hallStart}:00+03:00`,end:`${hallEnd}:00+03:00`,monthly,amount:hallTotal}); }
  function settings(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); void send({action:"settings",currency:f.get("currency"),deposit:f.get("deposit"),refund:f.get("refund"),hospitality:f.get("hospitality")}); }
  return <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-6 p-4 md:p-8">
    <header><h1 className="font-display text-3xl">Guest bill and halls</h1><p className="mt-2 text-muted">Review a stay, record charges and deposits, and settle the bill at departure.</p></header>
    <label className="block max-w-md font-semibold">Booking<select className={input} value={id} onChange={e => { setBill(null); setId(e.target.value); }}><option value="">Choose a booking</option>{id && !bookings.some(b=>b.id===id) && <option value={id}>Selected booking</option>}{bookings.map(b=><option value={b.id} key={b.id}>{b.reference} — {b.status.replaceAll("_"," ")}</option>)}</select><span className="text-sm font-normal text-muted">Showing the first 50 bookings. Open an older booking from the bookings page.</span></label>
    {retryable.pending && <div role="alert" className="rounded-lg border border-warning bg-warning-soft p-4"><p>A previous change has an uncertain result. Retry it before making another change.</p><button type="button" className={`${button} mt-3`} disabled={busy} onClick={()=>void retryPending()}>Retry saved request</button></div>}
    {message && <p role="status" className="rounded-lg border border-border bg-surface p-3">{message}</p>}
    {bill && <>
      <section className={panel}><div className="flex flex-wrap justify-between gap-2"><h2 className="text-xl font-semibold">{bill.reference}</h2><span>{bill.status.replaceAll("_"," ")}</span></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[340px] text-left text-sm"><thead><tr className="border-b border-border"><th className="py-2">Item</th><th>Category</th><th className="text-right">Amount</th></tr></thead><tbody>{bill.items.map((item,i)=><tr key={i} className="border-b border-border"><td className="py-2">{item.description}</td><td>{item.category}</td><td className="text-right">{money(item.amount)}</td></tr>)}</tbody></table></div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3"><div><dt>Total charges</dt><dd className="text-lg font-semibold">{money(bill.total)}</dd></div><div><dt>Payments</dt><dd className="text-lg font-semibold">{money(bill.paid)}</dd></div><div><dt>{Number(bill.balance)<0?"Customer credit":"Outstanding"}</dt><dd className="text-lg font-semibold">{money(Math.abs(Number(bill.balance)))}</dd></div></dl>
        {bill.payments.length > 0 && <div className="mt-4"><h3 className="font-semibold">Payments received</h3><ul>{bill.payments.map((payment,i)=><li key={i} className="flex justify-between gap-3 text-sm"><span>{payment.description}</span><span>{money(payment.amount)}</span></li>)}</ul></div>}
        <PaymentReversal payments={bill.payments} busy={busy || retryable.pending} onSave={send} />
        <p className="mt-4 text-sm">Deposit collected {money(bill.deposit_collected)} · Refunded {money(bill.deposit_refunded)} · Deducted {money(bill.deposit_deducted)} · Held {money(bill.deposit_held)} · Required {money(bill.settings.deposit_required)}</p>
        {!bill.settings.currency && <p className="mt-2 text-sm text-muted">Currency has not been configured.</p>}
        {bill.settings.deposit_refund_conditions && <p className="mt-2 text-sm">Refund conditions: {bill.settings.deposit_refund_conditions}</p>}
        {bill.entitlements.map((e,i)=><p key={i} className="mt-2 text-sm">Complimentary hospitality for {e.month_start.slice(0,7)}{e.description ? `: ${e.description}` : " — details not configured"}</p>)}
        {bill.status === "checked_in" && <button type="button" className={`${button} mt-5`} disabled={busy || retryable.pending || Number(bill.balance)!==0 || Number(bill.deposit_held)!==0} onClick={()=>void send({action:"checkout"})}>Complete checkout</button>}
      </section>
      <HallReservations halls={bill.halls} busy={busy || retryable.pending} onSave={send}/>
      {bill.status === "checked_in" && <section className={panel}><h2 className="text-xl font-semibold">Deduct from deposit</h2><p className="mt-2 text-sm text-muted">Apply the deposit to an existing unpaid bill, or record and settle a new charge such as damage. Confirm the reason with the guest.</p><form onSubmit={deduction} className="mt-4 grid gap-3 md:grid-cols-3"><label>Deduction type<select name="kind" className={input}><option value="apply">Apply to existing balance</option><option value="charge">New charge paid from deposit</option></select></label><label>Amount<input name="amount" type="number" min="0.01" step="0.01" required className={input}/></label><label>Reason<input name="reason" required maxLength={200} className={input}/></label><button disabled={busy || retryable.pending} className={button}>Record deduction</button></form></section>}
      <div className="grid items-start gap-6 lg:grid-cols-2"><section className={panel}><h2 className="text-xl font-semibold">Add a charge or payment</h2><form className="mt-4 grid gap-4" onSubmit={entry}><label>Entry type<select name="kind" className={input}><option value="laundry">Laundry charge</option><option value="other">Other charge</option><option value="payment">Bill payment</option><option value="collection">Deposit collected</option><option value="refund">Deposit refunded</option></select></label><label>Amount<input name="amount" type="number" min="0.01" step="0.01" required className={input}/></label><label>Description or payment note<input name="description" maxLength={200} className={input}/></label><button className={button} disabled={busy || retryable.pending}>Save entry</button></form></section>
      <section className={panel}><h2 className="text-xl font-semibold">Book an event hall</h2><p className="mt-2 text-sm text-muted">Times use the hotel’s local time. Monthly seminars repeat daily from the first to the last day of the month.</p><form className="mt-4 grid gap-4" onSubmit={hall}><label>Hall<select name="hall" className={input}>{HALLS.map(hall=><option key={hall.id} value={hall.id}>{hall.name} (Hall {hall.id})</option>)}</select></label><label>Event<select name="event" className={input}><option value="seminar">Seminar</option><option value="party">Party</option><option value="wedding">Wedding</option><option value="graduation">Graduation</option></select></label><label>Start<input name="start" type="datetime-local" required value={hallStart} onChange={e=>setHallStart(e.target.value)} className={input}/></label><label>End<input name="end" type="datetime-local" required value={hallEnd} onChange={e=>setHallEnd(e.target.value)} className={input}/></label><label className="flex gap-2"><input type="checkbox" checked={monthly} onChange={e=>setMonthly(e.target.checked)}/> Daily seminar for the full month</label><label>{monthly ? "Agreed monthly total" : "Rate per hour"}<input name="amount" type="number" min="0" step="0.01" required value={hallRate} onChange={e=>setHallRate(e.target.value)} className={input}/></label>{!monthly && hallRate && Number.isFinite(hallHours) && hallHours > 0 && <p className="text-sm">{hallHours} hours · Total {money(hallTotal)}</p>}<button className={button} disabled={busy || retryable.pending}>Save hall booking</button></form></section></div>
      {admin && <section className={panel}><h2 className="text-xl font-semibold">Deposit and hospitality settings</h2><form key={version} onSubmit={settings} className="mt-4 grid gap-4 md:grid-cols-2"><label>Currency<input name="currency" maxLength={20} defaultValue={bill.settings.currency || ""} className={input}/></label><label>Required deposit<input name="deposit" type="number" min="0" step="0.01" required defaultValue={bill.settings.deposit_required} className={input}/></label><label>Refund conditions<textarea name="refund" maxLength={1000} defaultValue={bill.settings.deposit_refund_conditions} className={input}/></label><label>Complimentary hospitality description<textarea name="hospitality" maxLength={1000} defaultValue={bill.settings.hospitality_description} className={input}/></label><button className={button} disabled={busy || retryable.pending}>Save settings</button></form></section>}
    </>}
  </main>;
}
