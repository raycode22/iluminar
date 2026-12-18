# ADR-003: Local-First Development and Cloudflare Hosting

- Status: Accepted direction; production runtime details pending validation.
- Decision: Build and test locally first using Docker Compose PostgreSQL. Cloudflare is the intended eventual application and edge platform. Supabase is the intended hosted PostgreSQL provider. Railway is not part of the plan.
- Candidate Cloudflare services: Workers, DNS, CDN, WAF, Hyperdrive, Queues, Workflows, Cron Triggers, R2, Turnstile.
- Rationale: Keep early development inexpensive and portable while aligning eventual hosting around Cloudflare.
- Consequences: Verify Next.js runtime/adapter compatibility. Design background job contracts independently of the queue engine. Do not assume Graphile Worker can run unchanged in Workers. Production deployment requires an approved runtime design and explicit approval.
