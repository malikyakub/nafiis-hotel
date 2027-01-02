// Brand facts and contact details (design: "Coral Stone & Ocean"). M.K signs off the final branding
// (Dev Tasks TASK-44). UI colours live in app/globals.css; `colors` below is only for places CSS
// can't reach (viewport theme colour, emails, OG images, PDF receipts).
export const brand = {
  name: "Hotel Wardheere",
  tagline: "Rooms and event halls",
  meaning: "a place to stay",
  city: "Mogadishu",
  contact: {
    street: "Makah al Mukaramah",
    district: "",
    country: "Somalia",
    // Shown as written; `phoneHref` is the same number for tel: links.
    phone: "617667792",
    phoneHref: "617667792",
    email: "",
    airportMinutes: 0,
  },
  colors: {
    brand: "#080c50",
    accent: "#805a00",
    foreground: "#14202B",
    background: "#F7F3EC",
  },
} as const;
