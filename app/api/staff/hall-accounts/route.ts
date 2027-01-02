import { requireRole } from "@/lib/auth/require-role";
import { failure, json, sameOrigin } from "@/lib/http";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET() {
 try { const {supabase}=await requireRole("admin","receptionist"); const {data,error}=await supabase.rpc("wardheere_hall_accounts"); if(error) throw error; return json({accounts:data}); }
 catch(error){return failure("hall.accounts",error);}
}
export async function POST(request:Request) {
 try { sameOrigin(request); const {supabase}=await requireRole("admin","receptionist"); const body=await request.json();
  if(!body || typeof body!=="object" || Array.isArray(body) || typeof body.name!=="string" || body.name.trim().length<2 || body.name.length>120 || typeof body.phone!=="string" || body.phone.length>30) return json({error:"Enter the customer name and a valid phone number."},400);
  const requestId=request.headers.get("Idempotency-Key")||"";if(!UUID.test(requestId))return json({error:"A valid request key is required."},400);
  const {data,error}=await supabase.rpc("wardheere_execute_once",{p_request:requestId,p_operation:"create_hall_account",p_arguments:{name:body.name,phone:body.phone}}); if(error) {const definitive=["P0001","23514","22P02","22023"].includes(error.code);return json({error:"Could not create the hall account. Check the customer details.",definitive},definitive?409:503);} return json(data);
 } catch(error){return failure("hall.account.create",error);}
}
