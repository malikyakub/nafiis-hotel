import type { Metadata } from "next";
import { Container } from "@/components/ui/container";
import { liveContact } from "@/lib/live-content";
export const metadata: Metadata = { title: "Contact" };
export default async function ContactPage() {
 const contact = await liveContact();
 return <Container className="py-20"><h1 className="font-display text-4xl">Contact Hotel Wardheere</h1><p className="mt-4 text-muted">Contact details are provided by hotel management.</p><div className="mt-8 space-y-3">{contact.phone && <p><a className="text-brand underline" href={`tel:${contact.phoneHref}`}>{contact.phone}</a></p>}{contact.email && <p><a className="text-brand underline" href={`mailto:${contact.email}`}>{contact.email}</a></p>}{contact.address && <p>{contact.address}</p>}{!contact.phone && !contact.email && !contact.address && <p>Contact details have not yet been confirmed.</p>}</div></Container>;
}
