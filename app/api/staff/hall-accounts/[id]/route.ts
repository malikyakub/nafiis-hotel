import { requireRole } from "@/lib/auth/require-role";
import { failure, json, sameOrigin } from "@/lib/http";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Context={params:Promise<{id:string}>};
export async function GET(_request:Request,context:Context) {
 try {const {id}=await context.params;if(!UUID.test(id))return json({error:"Invalid account."},400);const {supabase}=await requireRole("admin","receptionist");const {data,error}=await supabase.rpc("wardheere_hall_bill",{p_account:id});if(error)throw error;return json({bill:data});}catch(error){return failure("hall.bill",error);}
}
export async function POST(request:Request,context:Context) {
 try {sameOrigin(request);const {id}=await context.params;if(!UUID.test(id))return json({error:"Invalid account."},400);const {supabase}=await requireRole("admin","receptionist");const b=await request.json();if(!b || typeof b!=="object" || Array.isArray(b))return json({error:"Invalid form."},400);
  const requestId=request.headers.get("Idempotency-Key")||"";if(!UUID.test(requestId))return json({error:"A valid request key is required."},400);
  let operation:string;let args:Record<string,unknown>;
  if(b.action==="hall" || b.action==="hall_change") {
   if(b.action==="hall_change" && (!UUID.test(b.reservation || "") || !["edit","cancel"].includes(b.change) || typeof b.reason!=="string" || !b.reason.trim() || b.reason.length>200)) return json({error:"Enter a valid reservation and reason."},400);
   const editing=b.action==="hall" || b.change==="edit", hall=Number(b.hall),amount=Number(b.amount);
   if(editing && (![1,2].includes(hall) || !["seminar","party","wedding","graduation"].includes(b.event) || !Number.isFinite(amount) || amount<0 || amount>10000000 || typeof b.start!=="string" || typeof b.end!=="string" || !Number.isFinite(Date.parse(b.start)) || !Number.isFinite(Date.parse(b.end)))) return json({error:"Check the hall details."},400);
   if(b.action==="hall") {if(typeof b.monthly!=="boolean")return json({error:"Choose a booking type."},400);operation="hall_only";args={owner:id,hall,event:b.event,start:b.start,end:b.end,monthly:b.monthly,amount};}
   else {operation="hall_change";args={owner:id,reservation:b.reservation,change:b.change,reason:b.reason,hall:editing?hall:null,event:editing?b.event:null,start:editing?b.start:null,end:editing?b.end:null,amount:editing?amount:null};}
  } else if(b.action==="payment") {
   const amount=Number(b.amount);if(!Number.isFinite(amount)||amount<=0||typeof b.note!=="string"||b.note.length>200)return json({error:"Check the payment."},400);
   operation="hall_payment";args={owner:id,amount,note:b.note};
  } else if(b.action==="reverse") {
   const amount=Number(b.amount);if(!UUID.test(b.payment||"")||!Number.isFinite(amount)||amount<=0||typeof b.reason!=="string"||!b.reason.trim()||b.reason.length>200)return json({error:"Check the reversal."},400);
   operation="reverse";args={owner:id,source:"hall",payment:b.payment,amount,reason:b.reason};
  } else return json({error:"Unknown action."},400);
  const result=await supabase.rpc("wardheere_execute_once",{p_request:requestId,p_operation:operation,p_arguments:args});
  if(result.error){const code=result.error.code;const definitive=["P0001","23P01","23514","23503","22P02","22023"].includes(code);return json({error:code==="23P01"?"The hall is already booked for part of that time.":"Could not save. Check the account, amount and reservation details.",definitive},definitive?409:503);}
  return json(result.data);
 }catch(error){return failure("hall.account.write",error);}
}
