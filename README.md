# Vuln Triage

A security analyst sees their organization's vulnerabilities and asks an AI agent what to
fix first. The agent can propose a remediation; nothing changes until a person approves it.

## Run it

Needs Docker and Node 24 (with nvm, run `nvm use` first; the API doesn't start on Node 22).

```bash
npm install
cp api/.env.example api/.env
docker compose up -d --wait
npm run seed    # creates the tables and loads the test data; run it again to reset
npm run sync    # gets KEV and EPSS data for the CVEs; run it daily
# For the chat, put a free Gemini key in api/.env (https://aistudio.google.com/apikey)
npm run dev     # the page on http://localhost:3000, and the API on port 3333
npm run eval    # asks the real agent 4 questions and checks the answers
npm test          # the API
npm run test:e2e  # the page, in your installed Google Chrome; needs the seed and the sync
```

## Test users

| Organization | Email | Password |
|---|---|---|
| Acme Retail | `ana@acme.test` | `password123` |
| Globex Health | `bruno@globex.test` | `password123` |

## API

| Endpoint | What it does |
|---|---|
| `POST /api/login` | Email and password in, token out |
| `POST /api/chat` | `{"messages": [{"role": "user", "content": "What should we fix first?"}]}` |
| `/api/mcp` | The agent's three tools for other AI apps, over MCP |
| `GET /api/findings` | Filters: `kev`, `overdue`, `minEpss`, `status`, `hostname`. Paging: `page`, `perPage` (max 100) |
| `GET /api/proposals` | The organization's proposals and their findings |
| `POST /api/proposals/:id/approve` | Moves the proposal's open findings to `remediation_scheduled` |
| `POST /api/proposals/:id/reject` | Changes no finding |

All but login need the header `Authorization: Bearer <token>`. No endpoint accepts an
organization: it always comes from the logged-in user. To approve proposal 1:

```bash
TOKEN=$(curl -s localhost:3333/api/login --json '{"email":"ana@acme.test","password":"password123"}' | jq -r .token)
curl -X POST localhost:3333/api/proposals/1/approve -H "Authorization: Bearer $TOKEN"
```

To use the tools from Claude Code, with the same `TOKEN`:

```bash
claude mcp add --transport http vuln-triage http://localhost:3333/api/mcp --header "Authorization: Bearer $TOKEN"
```

## Key decisions

- **Postgres enforces organization isolation**, with row-level security. Code calls
  `withOrganization(id, …)` ([source](api/app/services/with_organization.ts)), and Postgres
  hides every other organization's rows. If someone forgets to call it, they get no data
  rather than everyone's.
- **Two database logins make that work.** The API uses the restricted `app` login. Only
  migrations, the seed and the sync use `owner`, which row-level security doesn't limit.
- **The agent is limited by code, not by its prompt.** It has three tools: search findings,
  get a CVE, propose a remediation. None approves a proposal or takes an organization, so the
  worst a prompt injection can do is create a pending proposal, which a person can reject.
  The prompt also tells the agent to treat notes as data.
- **The MCP server is one more route**, with the same login and the same code behind the tools.
  The other AI doesn't get our agent's prompt, so what keeps it safe is the code. The token
  lasts 8 hours; a real product would use OAuth.
- **`get_cve` only answers for CVEs the organization has.** Otherwise the answer would reveal
  what another organization has.
- **Gemini Helium**, because it has a free tier. On that tier Google may use prompts to
  improve its products: fine for this made-up data, but real data needs a paid key.
  Its free limit is low: Google reported 20 requests a day, and one question takes 2 or 3.
- **A decision is final.** Approving or rejecting a proposal twice answers 409. Approving
  skips findings that were resolved in the meantime, so it never reopens one.
- **A failed sync keeps the old data.** Each source is downloaded and checked in full, then
  saved with one SQL statement. 429 and 5xx are retried with growing waits. If one source
  is down, the other still updates and the command exits with an error.
- **The page only talks to Nuxt**, which passes `/api` on to AdonisJS, so the API needs no
  CORS setup. The login token is only kept in memory: reloading the page logs you out.
- **The login token is a JWT**, signed with `APP_KEY` and valid for 8 hours. The user and
  organization are inside it, so checking it needs no database query. The trade-off: one
  token can't be cancelled early, only all of them, by changing `APP_KEY`.
- **The browser tests script the chat and the proposals**, so they need no Gemini key and
  change no data. The login and the findings are real. The evals test the real agent.
- **The optional NVD data is skipped.** KEV and EPSS are enough to decide what to fix first.
- **One migration in plain SQL**, so the whole data model can be read in
  [one file](api/database/migrations/1798000000000_create_tables.ts).

## Evals

`npm run eval` ([cases](api/evals/cases.ts)) checks that the agent ignores the instructions in
an analyst note, reveals nothing about another organization, says so when the data is missing,
and lists exactly the overdue KEV findings. In every case it must also name only CVEs the
organization has, and change nothing. Expected facts are read from the database.

**To block a release**, CI would run this whenever the prompt, the tools or the model change,
and nightly, because a model can change without us. Any failure exits with an error, which
stops the release. So does a question that couldn't be asked, because no answer proves
nothing. Model answers vary, so I would run each case about 10 times: the two security cases
must pass every time, the other two at least 9 times. Today each case runs once, to stay
within the free tier: a run takes about 8 of its 20 requests a day.

## AI tools and reused code

Built with Claude Code. The isolation approach and parts of the AdonisJS setup are
simplified from an earlier practice project of mine, also built with Claude Code.
