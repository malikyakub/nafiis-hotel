import { requireRole } from "@/lib/auth/require-role";
import { failure, json, sameOrigin } from "@/lib/http";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const { id } = await context.params;
    if (!UUID.test(id)) return json({ error: "Invalid booking." }, 400);
    const { supabase } = await requireRole("admin", "receptionist");
    const { data, error } = await supabase.rpc("wardheere_bill", { p_booking: id });
    if (error) throw error;
    return json({ bill: data });
  } catch (error) { return failure("folio.read", error); }
}
export async function POST(request: Request, context: Context) {
  try {
    sameOrigin(request);
    const { id } = await context.params;
    if (!UUID.test(id)) return json({ error: "Invalid booking." }, 400);
    const { supabase, profile } = await requireRole("admin", "receptionist");
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid form." }, 400);
    const requestId = request.headers.get("Idempotency-Key") || "";
    if (!UUID.test(requestId)) return json({error:"A valid request key is required."},400);
    let operation: string;
    let args: Record<string, unknown>;
    if (body.action === "entry") {
      const amount = Number(body.amount);
      if (!["laundry", "other", "payment", "collection", "refund"].includes(body.kind) || !Number.isFinite(amount) || amount <= 0 || amount > 10000000 || typeof body.description !== "string" || body.description.length > 200) return json({ error: "Check the entry and amount." }, 400);
      operation="folio_entry"; args={owner:id,kind:body.kind,amount,description:body.description};
    } else if (body.action === "reverse") {
      const amount = Number(body.amount);
      if (!["room", "stay"].includes(body.source) || !UUID.test(body.payment || "") || !Number.isFinite(amount) || amount <= 0 || typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > 200) return json({error:"Check the payment, amount and reason."},400);
      operation="reverse"; args={owner:id,source:body.source,payment:body.payment,amount,reason:body.reason};
    } else if (body.action === "deduct") {
      const amount = Number(body.amount);
      if (!["apply","charge"].includes(body.kind) || !Number.isFinite(amount) || amount <= 0 || typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > 200) return json({error:"Check the deduction and reason."},400);
      operation="deduct"; args={owner:id,kind:body.kind,amount,reason:body.reason};
    } else if (body.action === "hall_change") {
      if (!UUID.test(body.reservation || "") || !["edit","cancel"].includes(body.change) || typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > 200) return json({error:"Check the reservation and reason."},400);
      const amount=Number(body.amount), hall=Number(body.hall);
      if (body.change === "edit" && (![1,2].includes(hall) || !["seminar","party","wedding","graduation"].includes(body.event) || !Number.isFinite(amount) || amount<0 || amount>10000000 || typeof body.start!=="string" || typeof body.end!=="string" || !Number.isFinite(Date.parse(body.start)) || !Number.isFinite(Date.parse(body.end)))) return json({error:"Check the hall details."},400);
      operation="hall_change"; args={owner:id,reservation:body.reservation,change:body.change,reason:body.reason,hall:body.change === "edit" ? hall : null,event:body.change === "edit" ? body.event : null,start:body.change === "edit" ? body.start : null,end:body.change === "edit" ? body.end : null,amount:body.change === "edit" ? amount : null};
    } else if (body.action === "hall") {
      const amount = Number(body.amount), hall = Number(body.hall);
      if (![1, 2].includes(hall) || !["seminar", "party", "wedding", "graduation"].includes(body.event) || !Number.isFinite(amount) || amount < 0 || amount > 10000000 || typeof body.start !== "string" || typeof body.end !== "string" || !Number.isFinite(Date.parse(body.start)) || !Number.isFinite(Date.parse(body.end)) || typeof body.monthly !== "boolean") return json({ error: "Check the hall booking details." }, 400);
      operation="room_hall"; args={owner:id,hall,event:body.event,start:body.start,end:body.end,monthly:body.monthly,amount};
    } else if (body.action === "settings" && profile.role === "admin") {
      const deposit = Number(body.deposit);
      if (!Number.isFinite(deposit) || deposit < 0 || deposit > 10000000 || typeof body.currency !== "string" || body.currency.length > 20 || typeof body.refund !== "string" || body.refund.length > 1000 || typeof body.hospitality !== "string" || body.hospitality.length > 1000) return json({error:"Check the settings."},400);
      operation="settings"; args={currency:body.currency,deposit,refund:body.refund,hospitality:body.hospitality};
    } else if (body.action === "checkout") {
      operation="checkout"; args={owner:id};
    } else return json({ error: "Unknown action." }, 400);
    const result = await supabase.rpc("wardheere_execute_once", {p_request:requestId,p_operation:operation,p_arguments:args});
    if (result.error) {
      const code = result.error.code;
      const definitive = ["P0001", "23P01", "23514", "23503", "22P02", "22023"].includes(code);
      return json({ error: code === "23P01" ? "The hall is already booked for part of that time." : "Could not save. Check booking status, dates, balance and deposit, then try again.", definitive }, definitive ? 409 : 503);
    }
    return json(result.data);
  } catch (error) { return failure("folio.write", error); }
}
