# Vuln Triage

A security analyst sees their organization's vulnerabilities and asks an AI agent what to
fix first. The agent can propose a remediation; nothing changes until a person approves it.

## Run it

Needs Docker and Node 24 (with nvm, run `nvm use` first).

```bash
npm install
cp api/.env.example api/.env   # then add a Gemini key, for the chat and the evals
docker compose up -d --wait
npm run seed      # creates the tables and loads the test data; run it again to reset
npm run sync      # gets the KEV and EPSS data
npm run dev       # http://localhost:3000, with the API on port 3333
npm run eval      # asks the real agent 4 questions; add "-- --runs=3" to repeat each one
npm test          # the API
npm run test:e2e  # the page, in your installed Google Chrome
```

| Test user | Password | Organization |
|---|---|---|
| `ana@acme.test` | `password123` | Acme Retail |
| `bruno@globex.test` | `password123` | Globex Health |

To use the agent's tools from Claude Code, over MCP:

```bash
TOKEN=$(curl -s localhost:3333/api/login --json '{"email":"ana@acme.test","password":"password123"}' | jq -r .token)
claude mcp add --transport http vuln-triage http://localhost:3333/api/mcp --header "Authorization: Bearer $TOKEN"
```

All the endpoints are in [routes.ts](api/start/routes.ts).

## Key decisions and trade-offs

- **Postgres enforces organization isolation**, with row-level security. All queries on an
  organization's data go through [`withOrganization`](api/app/services/with_organization.ts).
  If someone forgets it, they get no data rather than everyone's.
- **Two database logins.** The API uses `app`, which those rules limit. Migrations, the seed,
  the sync, the evals and the tests' setup use `owner`, which they don't.
- **The agent is limited by code, not only by its prompt.** No tool approves a proposal or
  takes an organization. The prompt says that analyst notes are data, but a prompt is not a
  guarantee: an injection could still cause a misleading answer or an unwanted proposal. It
  can't approve anything or reach another organization.
- **The MCP server is one more route**, with the same login and the same tools.
- **A failed sync keeps the old data.** Each source is downloaded and checked in full, then
  saved with one SQL statement. 429 and 5xx are retried with growing waits.
- **The login token is a JWT**, valid for 8 hours. Checking it needs no database query, but
  one token can't be cancelled early.
- **Gemini Helium**, because it has a free tier. There, Google may use prompts to improve its
  products: fine for this made-up data, but real data needs a paid key.

## What I skipped

- **NVD data**: I decided to use only KEV and EPSS, as they give me what I need to prioritize
  the CVEs.
- **Sorting**: findings always come most urgent first, in KEV and then by highest EPSS, so the
  most important ones are already at the top.
- **Saving the chat and the login**: reloading the page clears both. It wasn't required, and
  leaving it out kept the code simpler.

## Evals

The four [cases](api/evals/cases.ts) check that the agent ignores the instructions in an
analyst note, reveals nothing about another organization, says so when the data is missing,
and lists exactly the overdue KEV findings. Last result, on December 28, 2026, with 3 runs
of each: 12 of 12 passed.

Answers vary, so each question can be asked several times. The two security cases have to
pass every time, the other two at least 90% of the time. A question that couldn't be asked
counts as failed. The default is one run, because it takes about 8 requests and the free tier
gave me 20 a day.

**To block a release**, CI would run them 10 times each when the prompt, the tools or the
model change, and every night, because a model can change without us. If a case is below its
pass rate, the command exits with an error, and that stops the release.

## How I used AI tools

I used Claude Code to scaffold the project and then add the features step by step. It wrote
most of the code, and I went through it part by part to check if there were missing pieces.
I decided to change the original design to use JWT and to add browser tests with Playwright.
I also asked it to write and run the tests for the API and the web page. I have also added 
a short [CLAUDE.md](CLAUDE.md), so that Claude Code knows the security rules
in any future work.
