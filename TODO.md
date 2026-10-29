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
- [x] Shelf mode: snap whole rack, real file preview, 2-second AI loading state, detected Blue Ankara Set and Red Thrift Gown counts with editable +/- controls, spoken-quantity fallback UI, and voice/type price entry.
- [x] Individual mode: snap item with uploaded preview, XS–3XL multi-select chips, price field with voice affordance, quantity stepper, “Save & Snap Next”, live daily counter, and a list of added items.
- [x] Show dead-stock, demand-gap, best-seller/reorder, and visual-shelf intelligence cards with the supplied CJ Love metrics and examples.

## Grow — digital footprint and catalog
- [x] Show Turn Stock Into Sales, Digital Footprint Score 45/100, and “CJ Love is 45% visible online. Add 3 more items to reach 80%”.
- [x] Show the live six-product WhatsApp Catalog preview sourced from Individual Snap items, with prices and instant updates after saves.
- [x] Generate a canvas catalog image with six products, shop name, phone, names, and prices; support download.
- [x] Provide mocked WhatsApp Status, customer broadcast, Instagram Story with supplied caption, Google Business, closing-proof, and ghosted-customer follow-up actions with “Posted!” toast feedback; include supplied walk-in booster copy.

## Local interactions
- [x] Keep all data in local state with no backend: realistic camera file input/preview, simulated check-in timestamp, shelf AI processing delay, individual-save updates, canvas generation, and toast feedback for non-generation actions.
