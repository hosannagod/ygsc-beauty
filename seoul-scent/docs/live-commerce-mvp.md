# Live commerce desk

The new admin tabs are `/admin/live/storefronts` and `/admin/live/orders`. They reuse the existing host applicants, suppliers, products and sample assignments. The **Issue links** button creates a public `/live/store/{ref}` page and a private `/live/host/{token}` dashboard for each applicant whose details are complete. A private token is shown only at issuance. Rotating it invalidates the prior link.

Products need a supplier, `available` status and a positive live price before they can be assigned to a host. The admin can choose products and set a host revenue share of 15–30%. The store previews product names in Korean, English and Chinese, with English and Chinese descriptions and options where entered.

**Current release is a commerce preview.** Checkout is disabled and channels cannot be activated. The order and payment schema, central order page, fulfillment updates, commission snapshots, settlement audit and Excel export are prepared, but no payment or order is accepted through the public store yet. This prevents storing buyers' shipping data or promising sales before a verified PG flow exists.

Before enabling checkout, implement and test Toss Payments card and virtual account callbacks, server side payment verification, webhook handling, stock reservation, cancellation/refund reconciliation and order notification. Obtain the PG client/secret keys and approval, a seller support phone, confirmed shipping/exchange/refund policies, and at least one complete product detail with imagery. The 2026 business certificate gives the Hwaseong address; the 2024 mail order certificate gives the prior Seoul Gangseo address. Confirm the address accepted for PG review before applying.

The private host link is a bearer secret. Send it only to the corresponding host, and rotate it if disclosed. Seller documents are not stored or served by this module.

The host dashboard also has **Start broadcast** and **End broadcast** buttons. They write server timestamps to `live_sessions`; the admin can review the KST start/end times and duration at `/admin/live/sessions` and close a forgotten open session. These entries are self-reported check-ins. They do not prove that a TikTok or Instagram broadcast was actually live.

The public shop may show a shared **sample catalog preview** when a host has no confirmed product assignments. Preview products have no sale price or checkout controls and are not host sample allocations. The admin selects this list from existing cosmetic product records. Host cards show initials until a portrait is supplied. The host can upload their portrait from the private dashboard with consent for public display, or the admin can upload a photo received from the host. Avatars are stored in the database and served from the same site; external social profile image URLs are not hotlinked.
