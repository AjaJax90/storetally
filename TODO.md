# StoreTally implementation checklist

## Mobile-first StoreTally shell
- [x] Build a single React page in an iPhone-style frame with persistent Today / Inventory / Grow bottom navigation, CJ Love mock data, warm beige background, white rounded cards, terracotta actions, charcoal text, Inter font, boutique placeholders, and responsive card layouts.

## Today — daily proof and worker hours
- [x] Show CJ Love Boutique, Lokogoma, Abuja, Today: Oct 29, 2026, and an OPEN status with green dot.
- [x] Show Ada’s attendance card with selfie placeholder, “Checked in with Selfie at 9:03am”, “Check-out 8:14pm”, “Total: 11h 11m”, target 11h, and a “Check In with Selfie” action using a real file input, image preview, simulated camera treatment, and generated timestamp.
- [x] Show the 2×2 KPI row: Sales Today ₦87,500 (7 items), Cash Variance -₦1,200 with red “Needs Review”, Items Sold 7, Hours Open 8.5h / 11h.
- [x] Show Today’s Proof with morning/evening rack photos, AI copy “Morning 30 pcs. Evening 24 pcs. Logged sales 4 pcs. Variance: 2 pcs missing + ₦1,200 short. Review Rack B.”, cash/transfer/POS/debt reconciliation, and “Submit Closing Proof (3 Photos)” with “Cash + Rack + Receipt Book”.

## Inventory — capture and intelligence
- [x] Show “Inventory Intelligence - 80 items” with Shelf Snap Mode / Individual Snap Mode toggle and mode explanations.
- [x] Shelf mode: snap whole rack, real file preview, 2-second AI loading state, detected Royal Blue Palazzo Set and Emerald Green Maxi Dress counts with editable +/- controls, spoken-quantity fallback UI, and voice/type price entry.
- [x] Individual mode: snap item with uploaded preview, XS–3XL multi-select chips, price field with voice affordance, quantity stepper, “Save & Snap Next”, live daily counter, and a list of added items.
- [x] Show dead-stock, demand-gap, best-seller/reorder, and visual-shelf intelligence cards with the supplied CJ Love metrics and examples.

## Grow — digital footprint and catalog
- [x] Show Turn Stock Into Sales, Digital Footprint Score 45/100, and “CJ Love is 45% visible online. Add 3 more items to reach 80%”.
- [x] Show the live six-product WhatsApp Catalog preview sourced from Individual Snap items, with prices and instant updates after saves.
- [x] Generate a canvas catalog image with six products, shop name, phone, names, and prices; support download.
- [x] Provide mocked WhatsApp Status, customer broadcast, Instagram Story with supplied caption, Google Business, closing-proof, and ghosted-customer follow-up actions with “Posted!” toast feedback; include supplied walk-in booster copy.

## Store-scoped interactions
- [x] Keep the interface responsive with local UI state while persisting inventory, sales, attendance/history, customers, and inquiries to Supabase; retain realistic camera capture, simulated check-in timestamp, shelf AI processing delay, individual-save updates, canvas generation, and toast feedback for non-generation actions.

## StoreTally V3 outcomes
- [x] Permanent searchable proof history is stored in Supabase without auto-deletion; bottom-sheet history includes search by customer/item/date/staff, staff/payment filters, From–To date inputs, newest/oldest sorting, 20-at-a-time loading, proof thumbnails with full-image viewer, View Receipt / Proof, and CSV export.
- [x] Today includes Card B “Record Sale + Customer” with a three-step item, quantity/payment, and mandatory customer contact flow; phone uses +234 formatting, mock WhatsApp import, consent toggle, happy-customer photo/video capture, face-blur control, and auto-caption context.
- [x] Saving a sale updates local sales, customer records, item history, and current-day proof data; Grow includes customer search, repeat-customer mini-list, and WhatsApp follow-up links with prefilled messages.
- [x] Individual Snap uses boutique-only AI naming based on colour + fabric + modern cut, with editable AI name and Color/Fabric/Cut tags; inventory and catalog seed data use modern ready-to-wear language only.
- [x] Existing Today / Inventory / Grow, selfie, shelf scan, catalog generation, responsive shell, logo treatment, and local-state interactions remain available.

## StoreTally V2 foundation outcomes
- [x] First-screen auth gate supports Supabase Login and Create Store Account, store name/owner/email/+234 phone/password/location/logo upload, pending email confirmation setup, and Supabase profile/store records.
- [x] Supabase store-scoped tables preserve inventory, sales, attendance/history, customers, and inquiries per store; owner and staff roles gate tabs, revenue KPIs, and settings, with a one-time localStorage import bridge for existing CJ Love records.
- [x] Store logo/initials branding appears in the app header, store banner, auth preview, settings, and generated Grow catalog; owner settings can change store name and logo.
- [x] Attendance supports selfie check-in/check-out states, live elapsed timer, checkout hours, side-by-side history selfies, and an automatic 11pm checkout flag.
- [x] Card B is now Inquiry & Record Sale with Inquiry/Sales tabs, demand-gap inquiry capture, inventory search/category filters, gender session pills, item selection, quantity/payment/customer details, receipt and happy-customer controls, inventory reduction, customer updates, and inquiry storage.
- [x] Today’s AI read is a compact two-line expandable card with bullets, variance/recommendation context, Copy, and Regenerate actions; history remains a responsive bottom sheet.

- [x] Live check-in/check-out selfies upload to the store-scoped Supabase Storage bucket `storetally-proofs`; owner WhatsApp proof links resolve to durable public image URLs across devices.

## Hybrid store location
- [x] Create Store Account, Settings → Store profile, and Manage account → Add another business use a required free-text “Store Location / Market” field (minimum 3 characters), tappable location suggestion pills, and an optional City/State field with Abuja, Lagos, Onitsha, Kano, Port Harcourt, Ibadan, and Enugu datalist suggestions.
- [x] Store locations persist as “{store_location}, {city_state}” when City/State is supplied, otherwise as the typed store location; invalid locations show “Enter your shop location”.
- [x] Header and business switcher show the full saved location with truncation and a tooltip; demo owner and staff records use “Wuse II, Abuja”.

## Auth flow and profile auto-create
- [x] Email confirmation uses `/auth/callback`, exchanges the Supabase code, loads or creates the signed-in user's profile, and routes to `/dashboard` when businesses exist or `/create-store` when none exist.
- [x] Missing profiles are automatically inserted with the auth user id, email, metadata name or email prefix, gender, and phone; the previous “Your account profile is not ready yet” blocking error is removed.
- [x] Signup passes `emailRedirectTo` to the callback; create-store supports multiple businesses, free-text location plus city/state, and live-camera-only KYC selfies.

## Registration connectivity fix
- [x] Production Supabase browser URL and anon key are configured as protected production build values; the browser client trims values and uses PKCE with persistent sessions.
- [x] Initial owner membership creation is permitted by RLS after the owner creates a store, while existing store-scoped security policies remain enforced.
- [x] Authenticated pipeline verification passed for disposable user creation, sign-in session, profile path, store creation, initial owner membership, and cleanup.
