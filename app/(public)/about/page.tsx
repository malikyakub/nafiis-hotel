import type { Metadata } from "next";
import { Container } from "@/components/ui/container";
export const metadata: Metadata = { title: "About Hotel Wardheere" };
export default function AboutPage() {
 return <Container className="py-20"><h1 className="font-display text-4xl">Hotel Wardheere</h1><p className="mt-5 max-w-2xl text-lg text-muted">Stay in a single, double or VIP double room. The smaller seminar hall has chairs for seminars and council-style meetings. The main hall hosts graduations, parties, weddings and other celebrations.</p><p className="mt-4 max-w-2xl">5G Wi-Fi, television, air conditioning and parking are complimentary. Food and laundry are available for an additional charge.</p></Container>;
}
