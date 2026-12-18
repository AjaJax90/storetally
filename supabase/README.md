# Supabase setup

For the existing UUID-based StoreTally project, use
[`migrations/20261215_uuid_schema_compatibility.sql`](./migrations/20261215_uuid_schema_compatibility.sql)
as the schema compatibility baseline in the Supabase SQL Editor. Review and
back up the project first. Apply later dated migrations only when their
features are being deployed.

The migration is transactional and additive. It keeps the existing UUID
`inventory` and `sales` rows and native columns, adds the compatibility fields
and support tables used by the app, and maps the app's inventory/sale view onto
those native columns.

The migration also grants the authenticated role self-scoped access to
`profiles` and membership-scoped reads of `stores` and `store_members`. If login
authenticates but then fails with `403` errors for those tables, re-run the
updated compatibility migration in the same Supabase project used by the app.
It grants inventory and sales access through store-permission policies.
The owner-business RPC uses a UUID-derived join code, so it does not depend on
the schema where pgcrypto is installed. It also safely handles projects whose
store-creation trigger has already inserted the owner membership.

The migration grants `staff_status_logs` access to the `authenticated` role and
keeps its row-level policies scoped to the signed-in user's business. If that
table reports a permission error, re-run the compatibility migration and
confirm the app has an active Supabase session. Do not grant the table to
`anon`; an error naming `anon` indicates the request is not using an
authenticated session.

The updated migration also installs `record_business_sale`, which records a
sale and decrements stock atomically for the shared owner, manager, and staff
Sales workspace. Existing-item sales require `sales.write`; creating inventory
from a photo sale also requires `inventory.write`. Re-run the updated migration
in the SQL Editor before using this sales workflow.

Do not run [`schema.sql`](./schema.sql) or the legacy migrations against this
project; they expect text IDs and a different table shape. This repository does
not apply Supabase migrations automatically.

For staff check-in, break, return-from-break, and check-out selfie history,
apply [`migrations/20261216_staff_shift_selfies.sql`](./migrations/20261216_staff_shift_selfies.sql)
after the UUID compatibility migration. It adds a `proof_path` column to
`staff_status_logs`; the existing scoped authenticated policies continue to
control access.
