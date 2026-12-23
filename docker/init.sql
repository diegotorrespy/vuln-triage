-- Runs once, when the database volume is first created.

-- The API logs in as this role. It is not a superuser and owns no tables,
-- so Postgres applies the row-level security policies to it.
CREATE ROLE app LOGIN PASSWORD 'app';

-- A separate database, so tests never touch development data.
CREATE DATABASE vuln_triage_test;
