import type { Metadata } from "next";
import { Container } from "@/components/ui/container";
import { liveMenu } from "@/lib/live-content";
import { MenuTabs } from "@/components/ui/menu-tabs";
export const metadata: Metadata = { title: "Dining" };
export default async function DiningPage() {
 const menu = await liveMenu();
 return <Container className="py-20"><h1 className="font-display text-4xl">Dining</h1><p className="mt-4 text-muted">Food is available to order for an additional charge.</p><div id="menu" className="mt-10">{menu.length ? <MenuTabs sections={menu} /> : <p>Ask reception for the current menu and prices.</p>}</div></Container>;
}
