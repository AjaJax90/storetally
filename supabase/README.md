# Supabase setup

For the existing UUID-based StoreTally project, apply only
[`migrations/20261215_uuid_schema_compatibility.sql`](./migrations/20261215_uuid_schema_compatibility.sql)
in the Supabase SQL Editor. Review and back up the project first.

The migration is transactional and additive. It keeps the existing UUID
`inventory` and `sales` rows and native columns, adds the compatibility fields
and support tables used by the app, and maps the app's inventory/sale view onto
those native columns.

Do not run [`schema.sql`](./schema.sql) or the legacy migrations against this
project; they expect text IDs and a different table shape. This repository does
not apply Supabase migrations automatically.
