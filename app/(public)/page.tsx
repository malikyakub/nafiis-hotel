import { ArrowRight, LogIn } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { FaqList } from "@/components/ui/faq-list";
import { HeroVideo } from "@/components/ui/hero-video";
import { IconBubble } from "@/components/ui/icon-bubble";
import { Photo } from "@/components/ui/photo";
import { QuickBooking } from "@/components/ui/quick-booking";
import { Reveal } from "@/components/ui/reveal";
import { RoomCard } from "@/components/ui/room-card";
import { SectionHeading } from "@/components/ui/section-heading";
import { TextLink } from "@/components/ui/text-link";
import { FAQ, RESTAURANT_POINTS, ROOM_OPTIONS, STAY } from "@/lib/content";
import { photos } from "@/lib/photos";
import { HALLS } from "@/lib/halls";
import { requestBooking } from "./actions";
import { liveRooms } from "@/lib/live-content";

// Content (rooms, services, FAQ) lives in lib/content.ts; phone, email and address come from
// hotel settings (admin › Settings), with lib/brand.ts as the fallback.
// "Book a room" links go to the quick booking card (#book) until the guest booking flow has a page.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ROOM_TAKEN = "Another guest paid for the room you chose first, so your unpaid booking was cancelled. Do not send money for it. Please choose another room or dates below.";

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ROOMS = await liveRooms();
  // Set by the payment page when another guest's receipt was submitted first.
  const query = await searchParams;
  const roomTaken = query.notice === "room_taken";
  const checkIn = typeof query.check_in === "string" && DAY.test(query.check_in) ? query.check_in : null;
  const checkOut = typeof query.check_out === "string" && DAY.test(query.check_out) ? query.check_out : null;
  const initialStay = roomTaken && checkIn && checkOut ? { check_in: checkIn, check_out: checkOut } : undefined;
  // Set by a room page's "Book" button, e.g. /?room_type=garden#book.
  const initialRoom = typeof query.room_type === "string" ? query.room_type : undefined;
  return (
    <>
      {/* Hero */}
      <section className="relative isolate flex min-h-[600px] items-center overflow-hidden bg-foreground md:min-h-svh">
        <HeroVideo src="/videos/lobby.mp4" className="absolute inset-0 -z-20" />
        {/* Semi-transparent ink layer so the white text reads clearly over any frame of the video.
            Darker at the top behind the transparent header, and at the bottom where the hero ends. */}
        <div aria-hidden className="absolute inset-0 -z-10 bg-foreground/55" />
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-foreground/50 via-transparent to-foreground/40" />
        <Container className="flex w-full flex-col items-center gap-5 pt-28 pb-52 text-center md:gap-6 md:pt-36 lg:pb-36">
          <p className="animate-hero-in text-xs leading-4 font-semibold uppercase tracking-[0.16em] text-[color-mix(in_oklab,var(--accent)_35%,white)]">
            Welcome to Hotel Wardheere
          </p>
          <h1 className="max-w-[820px] animate-hero-in font-display text-[40px] leading-[44px] font-normal tracking-[-0.015em] text-white text-balance [animation-delay:80ms] md:text-[64px] md:leading-[68px]">
            A welcoming place to stay.
          </h1>
          <p className="max-w-[560px] animate-hero-in text-base leading-[26px] text-white/85 text-pretty [animation-delay:160ms] md:text-lg md:leading-7">
            Rooms, dining and event halls for your stay and special occasions.
          </p>
          <div className="flex animate-hero-in flex-wrap justify-center gap-3 pt-1 [animation-delay:240ms]">
            <ButtonLink href="#book">
              Book a room
              <ArrowRight aria-hidden />
            </ButtonLink>
            <ButtonLink href="/login" variant="outline-light">
              <LogIn aria-hidden />
              Sign in
            </ButtonLink>
          </div>
        </Container>
      </section>

      {/* Quick booking: pulled up by half its height (--qb-overlap) so it sits half on the hero.
          Card is 152px tall in one row (lg+), 264px stacked at md, 312px on phones (step 1). */}
      <section
        id="book"
        aria-label="Quick booking"
        className="relative z-10 -mt-[var(--qb-overlap)] scroll-mt-8 [--qb-overlap:156px] md:[--qb-overlap:132px] lg:[--qb-overlap:76px]"
      >
        <Container className="animate-hero-in [animation-delay:320ms]">
          <QuickBooking action={requestBooking} rooms={ROOM_OPTIONS} initialStay={initialStay} notice={roomTaken ? ROOM_TAKEN : undefined} initialRoom={initialRoom} />
        </Container>
      </section>

      {/* Rooms */}
      <section id="rooms" className="pt-16 pb-16 md:pt-24 md:pb-28">
        <Container>
          <Reveal>
            <SectionHeading
              eyebrow="Rooms"
              title="Rooms for your stay"
              lead="Choose a single, double or VIP double room."
              action={
                <ButtonLink href="/rooms" variant="secondary" className="hidden md:inline-flex">
                  All rooms
                  <ArrowRight aria-hidden />
                </ButtonLink>
              }
            />
          </Reveal>
          <ul className="mt-7 grid gap-4 md:mt-12 md:grid-cols-3 md:gap-6">
            {ROOMS.map((room, index) => (
              <Reveal as="li" key={room.slug} delay={index}>
                <RoomCard room={room} />
              </Reveal>
            ))}
          </ul>
        </Container>
      </section>

      {/* Restaurant */}
      <section id="restaurant" className="border-y border-border bg-surface py-16 md:py-28">
        <Container className="grid items-center gap-8 lg:grid-cols-[6fr_5fr] lg:gap-[72px]">
          <Reveal className="overflow-hidden rounded-[28px]">
            <Photo photo={photos.restaurant} sizes="(min-width: 1024px) 55vw, 100vw" className="h-72 rounded-[28px] md:h-[480px]" />
          </Reveal>
          <Reveal delay={1} className="flex flex-col gap-6">
            <SectionHeading
              eyebrow="Restaurant"
              title="Food available to order"
              lead="Ask reception about the menu and current prices."
            />
            <ul className="flex flex-col gap-3">
              {RESTAURANT_POINTS.map(({ icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-[15px] leading-[22px]">
                  <IconBubble icon={icon} />
                  {text}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/dining">
                See the menu
                <ArrowRight aria-hidden />
              </ButtonLink>
            </div>
          </Reveal>
        </Container>
      </section>

      {/* Event halls */}
      <section id="halls" className="py-16 md:py-28">
        <Container>
          <SectionHeading eyebrow="Events" title="Two halls for your occasion" lead="Contact reception for availability, arrangements and rates." />
          <ul className="mt-7 grid gap-4 md:mt-12 md:grid-cols-2 md:gap-6">
            {HALLS.map(hall => (
              <li key={hall.id} className="rounded-3xl border border-border bg-surface p-6 md:p-8">
                <h3 className="font-display text-2xl">{hall.name}</h3>
                <p className="mt-3 text-muted">{hall.description}</p>
              </li>
            ))}
          </ul>
          <ButtonLink href="/contact" variant="secondary" className="mt-6">Contact reception <ArrowRight aria-hidden /></ButtonLink>
        </Container>
      </section>

      {/* Your stay */}
      <section id="stay" className="lattice bg-brand py-16 md:py-28">
        <Container className="flex flex-col gap-10 md:gap-12">
          <Reveal>
            <SectionHeading
              tone="on-brand"
              eyebrow="Your stay"
              title="Everything taken care of."
              lead="Complimentary amenities and additional services are available during your stay."
              action={
                <ButtonLink href="#book" variant="outline-light" className="hidden md:inline-flex">
                  Book a room
                  <ArrowRight aria-hidden />
                </ButtonLink>
              }
            />
          </Reveal>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {STAY.map(({ icon: Icon, title, text }, index) => (
              <Reveal
                as="li"
                key={title}
                delay={index % 3}
                className="flex gap-4 rounded-3xl border border-white/15 bg-white/[0.06] p-5 transition-colors duration-300 hover:bg-white/[0.1] md:p-6"
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
                  <Icon aria-hidden className="size-5" />
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="font-display text-xl leading-[26px] font-normal text-white">{title}</h3>
                  <p className="text-sm leading-[21px] text-[#dce5ea]">{text}</p>
                </div>
              </Reveal>
            ))}
          </ul>
        </Container>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-border py-16 md:py-28">
        <Container className="grid gap-8 lg:grid-cols-[2fr_3fr] lg:gap-20">
          <Reveal className="flex flex-col gap-6 lg:sticky lg:top-28 lg:self-start">
            <SectionHeading
              eyebrow="Questions"
              title="Good to know before you come"
              lead="The things guests ask us most. Anything else, reception is a call away."
            />
            <p className="text-[15px] text-muted">
              Still wondering? <TextLink href="/contact">Contact us</TextLink>
            </p>
          </Reveal>
          <Reveal delay={1}>
            <FaqList items={FAQ} />
          </Reveal>
        </Container>
      </section>

    </>
  );
}
