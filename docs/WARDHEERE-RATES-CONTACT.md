# Wardheere room rates and contact details

The applied migration `20261226144553_wardheere_rates_contact.sql` sets single, double and VIP base rates to 25, 40 and 50 per night and clears their room-specific price overrides so future bookings use those rates. It does not change existing booking totals, physical rooms, payment details, or other hotel settings. It stops if any room name belongs to a different booking code.

It updates the existing `hotel_settings` row with ID 1, if present. If the hotel has no settings row, staff must configure one before payment checkout can retrieve payment instructions. The migration was applied to the connected project on 2026-12-26. Do not apply it again during local testing.

The isolated migration test uses PGlite. Install `@electric-sql/pglite` in a separate test environment, then set `WARDHEERE_PGLITE_MODULE` to the absolute path of its `dist/index.js` and run `node contracts/scripts/check-wardheere-rates.mjs`. This test creates an in-memory database and does not connect to Supabase.
