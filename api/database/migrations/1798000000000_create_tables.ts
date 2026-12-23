import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Every table, in plain SQL.
 *
 * Tables with an organization_id are protected by row-level security: Postgres
 * itself only shows the API the rows of the organization set by withOrganization().
 */
export default class extends BaseSchema {
  async up() {
    this.schema.raw(`
      CREATE TABLE organizations (
        id   integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name text NOT NULL
      );

      -- Not limited to one organization: login has to find a user before it knows theirs.
      CREATE TABLE users (
        id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        organization_id integer NOT NULL REFERENCES organizations ON DELETE CASCADE,
        email           text NOT NULL UNIQUE,
        password        text NOT NULL
      );

      -- Login tokens, in the format AdonisJS auth expects.
      CREATE TABLE auth_access_tokens (
        id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        tokenable_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
        type         text NOT NULL,
        name         text,
        hash         text NOT NULL,
        abilities    text NOT NULL,
        created_at   timestamptz,
        updated_at   timestamptz,
        last_used_at timestamptz,
        expires_at   timestamptz
      );

      -- Public data, shared by all organizations. The sync fills everything but the id.
      CREATE TABLE cves (
        id              text PRIMARY KEY,
        in_kev          boolean NOT NULL DEFAULT false,
        kev_added_on    date,
        kev_due_on      date,
        epss_score      double precision,
        epss_percentile double precision
      );

      CREATE TABLE assets (
        id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        organization_id integer NOT NULL REFERENCES organizations ON DELETE CASCADE,
        hostname        text NOT NULL,
        os              text NOT NULL CHECK (os IN ('Windows', 'Linux', 'macOS')),
        UNIQUE (organization_id, hostname),
        UNIQUE (organization_id, id)
      );

      -- The two-column foreign keys below make it impossible to link rows
      -- that belong to different organizations.
      CREATE TABLE findings (
        id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        organization_id integer NOT NULL,
        asset_id        integer NOT NULL,
        cve_id          text NOT NULL REFERENCES cves,
        status          text NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open', 'remediation_scheduled', 'resolved')),
        analyst_note    text,
        UNIQUE (asset_id, cve_id),
        UNIQUE (organization_id, id),
        FOREIGN KEY (organization_id, asset_id) REFERENCES assets (organization_id, id) ON DELETE CASCADE
      );

      CREATE TABLE proposals (
        id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        organization_id integer NOT NULL REFERENCES organizations ON DELETE CASCADE,
        reason          text NOT NULL,
        status          text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'rejected')),
        created_at      timestamptz NOT NULL DEFAULT now(),
        decided_by      integer REFERENCES users,
        decided_at      timestamptz,
        UNIQUE (organization_id, id),
        -- A decision always records who and when; a pending proposal has neither.
        CHECK ((status = 'pending') = (decided_by IS NULL)),
        CHECK ((status = 'pending') = (decided_at IS NULL))
      );

      CREATE TABLE proposal_findings (
        organization_id integer NOT NULL,
        proposal_id     integer NOT NULL,
        finding_id      integer NOT NULL,
        PRIMARY KEY (proposal_id, finding_id),
        FOREIGN KEY (organization_id, proposal_id) REFERENCES proposals (organization_id, id) ON DELETE CASCADE,
        FOREIGN KEY (organization_id, finding_id) REFERENCES findings (organization_id, id) ON DELETE CASCADE
      );
    `)

    // Organization isolation. With no organization set, the comparison is with
    // NULL, so no row matches: forgetting withOrganization() shows nothing.
    for (const table of ['assets', 'findings', 'proposals', 'proposal_findings']) {
      this.schema.raw(`
        ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
        CREATE POLICY own_organization ON ${table}
          USING (organization_id = nullif(current_setting('app.organization_id', true), '')::integer);
      `)
    }

    this.schema.raw(`
      ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
      CREATE POLICY own_organization ON organizations
        USING (id = nullif(current_setting('app.organization_id', true), '')::integer);
    `)

    // What the API's role may do. Anything not listed here is refused.
    this.schema.raw(`
      GRANT SELECT ON organizations, users, cves, assets, findings, proposals, proposal_findings TO app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON auth_access_tokens TO app;
      GRANT UPDATE (status) ON findings TO app;
      GRANT INSERT, UPDATE ON proposals TO app;
      GRANT INSERT ON proposal_findings TO app;
    `)
  }

  async down() {
    this.schema.raw(`
      DROP TABLE proposal_findings, proposals, findings, assets, cves,
        auth_access_tokens, users, organizations
    `)
  }
}
