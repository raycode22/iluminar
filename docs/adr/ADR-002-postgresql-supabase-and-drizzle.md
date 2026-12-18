# ADR-002: PostgreSQL, Supabase, and Drizzle

- Status: Accepted.
- Decision: PostgreSQL is the portable relational foundation. Use Drizzle ORM and Drizzle Kit. Develop against local PostgreSQL first. Supabase is the intended hosted PostgreSQL provider later.
- Rationale: Relational and analytical requirements favor SQL and portability.
- Consequences: Migrations remain in source control. Supabase-specific services are optional; keep credentials server-side. Validate connection/pooling mode for the eventual runtime.
