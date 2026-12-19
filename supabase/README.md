# Supabase migration

Open the Supabase dashboard for project `pfbfxycqzjfmgdjgpxvr`, then open
**SQL Editor** and run:

`migrations/20261219110352_base44_entities.sql`

This migration creates the tables equivalent to the project's Base44 entities
and an auth-user-to-profile trigger.

RLS is intentionally omitted. Before exposing these tables through an app,
enable RLS and add owner/admin policies. With RLS disabled, review Supabase
API grants carefully; API access could allow unauthorized read/write access.

