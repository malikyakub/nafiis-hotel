import {
  AirVent,
  CalendarCheck,
  Sparkles,
  Tv,
  UtensilsCrossed,
  Users,
  Wifi,
  type LucideIcon,
} from "lucide-react";
import { photos, type SitePhoto } from "./photos";

// Public-site content in one place, so every page tells the same story. Moves to the database
// (room types, menu) once the DB agent adds those tables; the pages only read from here.
// Copy is placeholder until the hotel signs it off.

// DEMO VALUES: realistic stand-ins so the site reads as finished. None of these are confirmed by
// the hotel; replace them here (and nowhere else) once it supplies the real figures.
export const DEMO = {
  checkIn: "14:00",
  checkOut: "11:00",
  receptionHours: "24 hours, every day",
  breakfastHours: "06:30–10:30",
  kitchenHours: "12:00–22:30",
  totalRooms: 32,
  openedYear: 2019,
  cancellation: "Unpaid bookings are cancelled automatically 24 hours after booking. To change or cancel a paid booking, call reception.",
  restaurantOpen: "Yes. The restaurant is open to everyone for breakfast, lunch and dinner, no booking needed.",
} as const;

// Times offered in the quick booking card: from check-in time to late evening, and early
// morning up to check-out time.
export const CHECK_IN_TIMES = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
export const CHECK_OUT_TIMES = ["11:00"];

// Room rates supplied by the hotel are in dollars.
export const usd = (amount: number) => `$${amount}`;

type Feature = { icon: LucideIcon; text: string };

export type Room = {
  slug: string;
  // Room type sent by the quick booking form (ROOM_TYPES in app/(public)/actions.ts).
  bookingType: string;
  name: string;
  photo: SitePhoto;
  // Per night, USD.
  price: number | null;
  specs: string;
  summary: string;
  description: string[];
  facts: Feature[];
  amenities: Feature[];
};

// In every room type.
export const SHARED_AMENITIES: Feature[] = [
  { icon: Wifi, text: "5G Wi-Fi" },
  { icon: AirVent, text: "Air conditioning" },
  { icon: Tv, text: "Television" },
];

// Photos are placeholders until the hotel supplies its own room photography.
export const ROOMS: Room[] = [
  { slug: "single", bookingType: "single", name: "Single room", photo: photos.gardenRoom, price: 25,
    specs: "Single room", summary: "A room for one guest.", description: ["Contact reception for room details."],
    facts: [{ icon: Users, text: "Up to 1 guest" }], amenities: SHARED_AMENITIES },
  { slug: "double", bookingType: "double", name: "Double room", photo: photos.oceanRoom, price: 40,
    specs: "Double room", summary: "A room for two guests.", description: ["Contact reception for room details."],
    facts: [{ icon: Users, text: "Up to 2 guests" }], amenities: SHARED_AMENITIES },
  { slug: "vip", bookingType: "vip", name: "VIP room", photo: photos.familySuite, price: 50,
    specs: "Double room", summary: "A VIP double room.", description: ["Contact reception for room details."],
    facts: [{ icon: Users, text: "Up to 2 guests" }], amenities: SHARED_AMENITIES },
];

export const ROOM_OPTIONS = [
  { value: "any", label: "Any room" },
  ...ROOMS.map((room) => ({ value: room.bookingType, label: room.name })),
];

export const roomBySlug = (slug: string) => ROOMS.find((room) => room.slug === slug);

// Only services the site already promises elsewhere (rooms lead, restaurant, location).
export const STAY: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Wifi, title: "5G Wi-Fi", text: "Complimentary Wi-Fi during your stay." },
  { icon: Tv, title: "Television", text: "TV is included." },
  { icon: AirVent, title: "Air conditioning", text: "Air conditioning is included." },
  { icon: CalendarCheck, title: "Free parking", text: "Parking is complimentary." },
  { icon: UtensilsCrossed, title: "Food", text: "Food is available to order for an additional charge." },
  { icon: Sparkles, title: "Laundry", text: "Laundry is available for an additional charge." },
];

export const RESTAURANT_POINTS: Feature[] = [
  { icon: UtensilsCrossed, text: "Food is available to order for an additional charge" },
];
export type MenuItem = { name: string; text: string; price: string };
export const MENU: { id: string; label: string; hours: string; items: MenuItem[] }[] = [];

export type GalleryItem = { photo: SitePhoto; category: "Hotel" | "Rooms" | "Dining" | "Mogadishu"; caption: string };

// Ordered for the home page, which shows the first seven.
export const GALLERY: GalleryItem[] = [
  { photo: photos.lobby, category: "Hotel", caption: "The lobby" },
  { photo: photos.oceanRoom, category: "Rooms", caption: "Ocean room" },
  { photo: photos.feast, category: "Dining", caption: "Breakfast" },
  { photo: photos.lidoBoats, category: "Mogadishu", caption: "Lido beach at low tide" },
  { photo: photos.reception, category: "Hotel", caption: "Reception" },
  { photo: photos.catch, category: "Mogadishu", caption: "The morning catch" },
  { photo: photos.familySuite, category: "Rooms", caption: "Family suite" },
  { photo: photos.lounge, category: "Hotel", caption: "The lounge" },
  { photo: photos.restaurant, category: "Dining", caption: "Somali dishes, cooked to order" },
  { photo: photos.gardenRoom, category: "Rooms", caption: "Garden room" },
  { photo: photos.cityNight, category: "Mogadishu", caption: "The city at night" },
  { photo: photos.lidoShore, category: "Mogadishu", caption: "Down to the sea" },
  { photo: photos.city, category: "Mogadishu", caption: "Rooftops to the coast" },
  { photo: photos.authPanel, category: "Mogadishu", caption: "Lido beach" },
];

export type Faq = { question: string; answer: string };

export const FAQ: Faq[] = [
  { question: "When is checkout?", answer: "Checkout is at 11:00 AM on your departure date." },
  { question: "What is included?", answer: "5G Wi-Fi, TV, air conditioning and parking are complimentary. Food and laundry are charged separately." },
  { question: "Is a deposit required?", answer: "A refundable deposit of 100 is required. Ask reception about the currency and refund conditions." },
  { question: "Are event halls available?", answer: "The smaller seminar hall is for seminars and meetings. The main hall is for graduations, parties and weddings. Ask reception about availability and rates." },
];
