# Runwise 2 architecture

The browser loads the React portal through Vite. Local development proxies same-origin API calls to Fastify on a loopback port. The built application is served directly by Fastify. The original repository is unnecessary at runtime.

| Layer | Code | Responsibility |
| --- | --- | --- |
| Session | apps/web/main.tsx | TanStack Query bootstrap, Supabase sign-in and company selection |
| Portal | apps/web/portal.tsx | Sidebar, header, modal lifecycle and sync with the map and form event handlers |
| Operations | apps/web/management.tsx, forms.tsx | Guide, depot, vehicles, trailers, drivers, customer feedback, PDA and consignment entry |
| Freight | apps/web/freight.tsx | TanStack Table with shared sort, filter and selection state |
| Dispatch | apps/web/dispatch.tsx | Unassigned panel, map, runs and metrics |
| Design | packages/ui, apps/web/theme.css, src/style.css | Tailwind utilities, Radix/CVA button using the shadcn composition pattern and existing measurements |
| Engine | src | Address matching, maps, driver rules, dispatch optimisation, run editor, PDF, CSV and business state |
| API | apps/api | Fastify, geographical APIs, authenticated cloud access and data stores |
| Contracts | packages/validation | Zod day contract, contacts and published load checks |

## Compatibility and remaining work

Legacy JavaScript still provides run cards, individual dialogs including run editing, dynamic rows, event delegation, routing, canvas drawing and PDF generation. The React dialog host sanitises legacy HTML. The original DOM-only renderer remains available to the regression harness. Changes to controls need browser tests as well as the original tests. Legacy build and server scripts are preserved for reference. Use the npm scripts for v2.

The client retains the planning-day contract. A PUT with a stale revision returns 409. The PostgreSQL adapter saves relational records transactionally and snapshots published runs. The implementation rewrites a day in one transaction. Writes are batched. High-volume use needs resource APIs, load tests and cross-day roster conflict handling. SQLite stores local snapshots. Postgres uses a single depot row per company. Jobs are unique per company and planning day to preserve historical data. Run stops record ordered connote positions. The web planner groups compatible addresses into physical stops. Read-only geodata is still supplied by local SQLite indexes.

Before production, test against hosted Supabase, harden tenant policies and application permissions, verify backups, validate the full routing and time-window rules server-side, benchmark large rosters, review GPS and customer data handling, add TLS, monitoring and deployment controls. The local panel simulates a device. The online driver web view polls for assigned work and stores receipts separately from day snapshots. Live phones, traffic, payment and messaging are outside this release.
