import { WardheereFolio } from "@/components/ui/wardheere-folio";
export default async function Page({ searchParams }: { searchParams: Promise<{ booking?: string }> }) { const { booking } = await searchParams; return <WardheereFolio admin initialId={booking} />; }
