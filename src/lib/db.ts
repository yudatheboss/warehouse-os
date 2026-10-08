import postgres from "postgres";
import { connection } from "next/server";
import { SAMPLE_PRODUCTS } from "./seed/sample-products";
import { nextSku } from "./sku";

/**
 * The one door to the database.
 *
 * Production reads the connection string from `DATABASE_URL`, or from
 * `POSTGRES_URL` when the Supabase ↔ Vercel integration set it. Local
 * development points `DATABASE_URL` at a local Postgres (see README, "Running
 * it locally"). There is no second driver: what runs locally is what runs live.
 */

export type Sql = ReturnType<typeof postgres>;

function connectionString(): string {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    throw new Error("No database configured. Set DATABASE_URL.");
  }
  return url;
}

function isLocal(url: string): boolean {
  return /@(localhost|127\.0\.0\.1)[:/]/.test(url);
}

function connect(): Sql {
  const raw = connectionString();
  /* The Supabase integration appends options such as `supa=base-pooler.x` to
     the URL. postgres.js forwards unknown URL options to the server as session
     settings, and Postgres rejects them, so the query string is dropped and SSL
     is set here instead. */
  const url = raw.split("?")[0];
  return postgres(url, {
    prepare: false, // required by Supabase's transaction pooler (port 6543)
    ssl: isLocal(url) ? false : "require",
    max: Number(process.env.DATABASE_POOL_MAX) || 10, // 1 for the local copy: PGlite has one connection
    idle_timeout: 20,
    onnotice: () => {}, // "already exists, skipping" is expected, not news

    types: {
      // COUNT(*) and SUM() come back as bigint/numeric; read them as numbers.
      bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: unknown) => String(x) },
      numeric: { to: 1700, from: [1700], parse: (x: string) => Number(x), serialize: (x: unknown) => String(x) },
    },
  });
}

/* One pool per server instance. In development Next reloads modules on every
   edit, so the pool is kept on globalThis to stop each reload opening another. */
const g = globalThis as unknown as { __wosSql?: Sql; __wosReady?: Promise<void> };

function pool(): Sql {
  if (!g.__wosSql) g.__wosSql = connect();
  return g.__wosSql;
}

// ---------------------------------------------------------------- schema ----

/**
 * Bump this whenever MIGRATIONS gains a step. The schema pass runs only when the
 * stored version is behind, not on every cold start.
 *
 * Every step is additive: new tables, new columns. Nothing is ever dropped or
 * rewritten. See AGENTS.md, "Data is added, never replaced".
 */
export const SCHEMA_VERSION = 16;

const MIGRATIONS: { version: number; sql: string; run?: (tx: Tx) => Promise<void> }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      /* Everyone who can sign in. Acme Supply and Acme Resale
         both have people here; company is free text so a third party needs no
         code change. People are archived, never deleted. */
      CREATE TABLE IF NOT EXISTS users (
        id            SERIAL PRIMARY KEY,
        email         TEXT NOT NULL UNIQUE,
        name          TEXT NOT NULL,
        company       TEXT NOT NULL,
        role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
        password_hash TEXT NOT NULL,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        archived_at   TIMESTAMPTZ
      );

      /* A sign-in. The cookie holds a random token; only its SHA-256 is
         stored, so a copy of this table cannot be used to sign in. */
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL
      );

      /* A place stock sits. Added, renamed, archived. Never deleted: every
         movement, sale and wire will point at one. */
      CREATE TABLE IF NOT EXISTS warehouses (
        id          SERIAL PRIMARY KEY,
        name        TEXT NOT NULL,
        location    TEXT NOT NULL DEFAULT '',
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by  INTEGER REFERENCES users(id),
        archived_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX IF NOT EXISTS warehouses_name_active
        ON warehouses (lower(name)) WHERE archived_at IS NULL;

      /* Every change anybody makes, with the record as it was before and as it
         is after. A rename overwrites the name on the warehouse row, and this
         is where the old name lives on. */
      CREATE TABLE IF NOT EXISTS activity (
        id        SERIAL PRIMARY KEY,
        at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        user_id   INTEGER REFERENCES users(id),
        entity    TEXT NOT NULL,
        entity_id INTEGER,
        action    TEXT NOT NULL,
        before    JSONB,
        after     JSONB
      );
      CREATE INDEX IF NOT EXISTS activity_entity ON activity (entity, entity_id, at DESC);
    `,
  },
  {
    version: 2,
    sql: `
      /* A Master SKU: one product, one code, whatever it is called on any
         channel. Archived, never deleted: stock and sales will point at it. */
      CREATE TABLE IF NOT EXISTS products (
        id           SERIAL PRIMARY KEY,
        sku          TEXT NOT NULL,          -- our code, generated, editable: NES-VERTUO-001
        name         TEXT NOT NULL,
        model_number TEXT NOT NULL DEFAULT '', -- the maker's or the old system's code: ENV120C
        upc          TEXT NOT NULL DEFAULT '',
        category     TEXT NOT NULL DEFAULT '', -- free text, so a new heading needs no code change
        supplier     TEXT NOT NULL DEFAULT '',
        notes        TEXT NOT NULL DEFAULT '',
        source       TEXT NOT NULL DEFAULT '', -- where the row came from, if it was imported
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by   INTEGER REFERENCES users(id),
        archived_at  TIMESTAMPTZ
      );
      /* A code identifies one product forever, archived or not. */
      CREATE UNIQUE INDEX IF NOT EXISTS products_sku ON products (upper(sku));
      /* Two live products with the same model number are one product entered
         twice. Blank model numbers are allowed to repeat. */
      CREATE UNIQUE INDEX IF NOT EXISTS products_model_active
        ON products (upper(model_number)) WHERE model_number <> '' AND archived_at IS NULL;
    `,
    // The starting list, loaded only into an empty table. See the seed file.
    run: async (tx) => {
      const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM products`;
      if (n > 0) return;
      const source = "the old system consignment list";
      for (const p of SAMPLE_PRODUCTS) {
        // The SKU is the one on the old system's Consignment tab (see migration 3).
        const sku = p.modelNumber || (await nextSku(tx, p.name));
        const [row] = await tx<{ id: number }[]>`
          INSERT INTO products (sku, name, model_number, category, notes, source)
          VALUES (${sku}, ${p.name}, ${p.modelNumber}, ${p.category}, ${p.notes ?? ""}, ${source})
          RETURNING id
        `;
        await logActivity(tx, {
          userId: null,
          entity: "product",
          entityId: row.id,
          action: "imported",
          after: { sku, name: p.name, model_number: p.modelNumber, category: p.category, source },
        });
      }
    },
  },
  {
    version: 3,
    /* Owner, 30 Sep 2026: the products keep the SKUs they have on Unlimited
       App's Consignment tab (ENV120C, VERTPOD). Migration 2 had given them
       generated codes (NES-VERTUO-001) instead.

       Backed up first: the whole products table is copied, as it stood, into
       products_backup_v3 before anything changes. Only rows that came from that
       list and that nobody has edited since are changed; each change is logged
       in activity with the old code, so a product still reads "SKU changed from
       NES-VERTUO-001 to ENV120C" in its history. */
    sql: `
      CREATE TABLE IF NOT EXISTS products_backup_v3 AS TABLE products;

      /* Supabase serves every table in the public schema through its web API
         to anyone holding the project's public key, unless row-level security
         is on. With it on and no policies, that API sees nothing. The app
         connects as the database owner, which RLS does not restrict. Every new
         table must get this line too (see AGENTS.md). */
      ALTER TABLE meta               ENABLE ROW LEVEL SECURITY;
      ALTER TABLE users              ENABLE ROW LEVEL SECURITY;
      ALTER TABLE sessions           ENABLE ROW LEVEL SECURITY;
      ALTER TABLE warehouses         ENABLE ROW LEVEL SECURITY;
      ALTER TABLE activity           ENABLE ROW LEVEL SECURITY;
      ALTER TABLE products           ENABLE ROW LEVEL SECURITY;
      ALTER TABLE products_backup_v3 ENABLE ROW LEVEL SECURITY;
    `,
    run: async (tx) => {
      type Row = { id: number; sku: string; model_number: string };
      const rows = await tx<Row[]>`
        SELECT p.id, p.sku, p.model_number FROM products p
        WHERE p.source = 'the old system consignment list'
          AND p.model_number <> ''
          AND upper(p.sku) <> upper(p.model_number)
          AND NOT EXISTS (
            SELECT 1 FROM activity a
            WHERE a.entity = 'product' AND a.entity_id = p.id AND a.action = 'edited'
          )
      `;
      for (const r of rows) {
        await tx`UPDATE products SET sku = ${r.model_number} WHERE id = ${r.id}`;
        await logActivity(tx, {
          userId: null,
          entity: "product",
          entityId: r.id,
          action: "edited",
          before: { sku: r.sku },
          after: { sku: r.model_number },
        });
      }
    },
  },
  {
    version: 4,
    /* Owner, 30 Sep 2026: a warehouse has no typed name. It is Warehouse 1,
       Warehouse 2, numbered by the app in order with no gaps, and what a person
       enters is its address.

       Backed up first into warehouses_backup_v4. The old name and location
       columns stay, filled, and are no longer shown: each existing warehouse's
       location moves into street as a starting point. The unique-name index is
       replaced by a unique number. */
    sql: `
      CREATE TABLE IF NOT EXISTS warehouses_backup_v4 AS TABLE warehouses;
      ALTER TABLE warehouses_backup_v4 ENABLE ROW LEVEL SECURITY;

      ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS number INTEGER;
      ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS street TEXT NOT NULL DEFAULT '';
      ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS suite  TEXT NOT NULL DEFAULT '';
      ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS city   TEXT NOT NULL DEFAULT '';
      ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS state  TEXT NOT NULL DEFAULT '';
      ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS zip    TEXT NOT NULL DEFAULT '';

      UPDATE warehouses w SET number = n.rn
      FROM (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM warehouses) n
      WHERE n.id = w.id AND w.number IS NULL;
      UPDATE warehouses SET street = location WHERE street = '' AND location <> '';

      ALTER TABLE warehouses ALTER COLUMN number SET NOT NULL;
      ALTER TABLE warehouses ALTER COLUMN name SET DEFAULT '';
      DROP INDEX IF EXISTS warehouses_name_active;
      CREATE UNIQUE INDEX IF NOT EXISTS warehouses_number ON warehouses (number);
    `,
  },
  {
    version: 5,
    sql: `
      /* A delivery: stock arriving at a warehouse. The units it brought are
         movements (below) that point back at it. The manifest, if there is
         one, is a row in files. */
      CREATE TABLE IF NOT EXISTS deliveries (
        id           SERIAL PRIMARY KEY,
        warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
        received_on  DATE NOT NULL,
        reference    TEXT NOT NULL DEFAULT '',  -- PO or manifest number
        supplier     TEXT NOT NULL DEFAULT '',
        note         TEXT NOT NULL DEFAULT '',
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by   INTEGER REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS deliveries_warehouse ON deliveries (warehouse_id, received_on DESC);

      /* Every change to stock is one row here, and stock on hand is only ever
         the sum of these rows. Nothing is stored as a total.

         qty is signed: +100 received, -20 when 20 move from unprocessed to
         processed (with a matching +20 processed row), and later -1 sold.
         state says which pile the units are in. kind says what happened:
         'received' and 'processed' today; 'sold', 'returned' and 'adjusted'
         when those steps are built. Rows written together by one action share
         an event_id. */
      CREATE TABLE IF NOT EXISTS movements (
        id           SERIAL PRIMARY KEY,
        event_id     TEXT NOT NULL,
        warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
        product_id   INTEGER NOT NULL REFERENCES products(id),
        qty          INTEGER NOT NULL CHECK (qty <> 0),
        state        TEXT NOT NULL CHECK (state IN ('processed', 'unprocessed')),
        kind         TEXT NOT NULL,
        delivery_id  INTEGER REFERENCES deliveries(id),
        at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by   INTEGER REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS movements_product   ON movements (product_id, at);
      CREATE INDEX IF NOT EXISTS movements_warehouse ON movements (warehouse_id, product_id);
      CREATE INDEX IF NOT EXISTS movements_delivery  ON movements (delivery_id);

      /* A stored document: a manifest today, sales exports and wire proofs
         later. The bytes live in Supabase Storage at storage_path; this row
         says what the file is and what it belongs to. Archived, never deleted. */
      CREATE TABLE IF NOT EXISTS files (
        id           SERIAL PRIMARY KEY,
        owner_type   TEXT NOT NULL,             -- 'delivery' today
        owner_id     INTEGER NOT NULL,
        storage_path TEXT NOT NULL UNIQUE,
        filename     TEXT NOT NULL,
        content_type TEXT NOT NULL DEFAULT '',
        size_bytes   BIGINT NOT NULL DEFAULT 0,
        uploaded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        uploaded_by  INTEGER REFERENCES users(id),
        archived_at  TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS files_owner ON files (owner_type, owner_id);

      ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
      ALTER TABLE movements  ENABLE ROW LEVEL SECURITY;
      ALTER TABLE files      ENABLE ROW LEVEL SECURITY;
    `,
  },
  {
    version: 6,
    sql: `
      /* People are invited, not given a password. An invited person has no
         password until they open their link and choose one. */
      ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

      /* A one-time link to set a password: an invite (7 days) or a reset
         (1 hour). Only the SHA-256 of the token is stored. Used or replaced
         links are kept, marked, never deleted. */
      CREATE TABLE IF NOT EXISTS password_links (
        id          SERIAL PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id),
        token_hash  TEXT NOT NULL UNIQUE,
        purpose     TEXT NOT NULL CHECK (purpose IN ('invite', 'reset')),
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by  INTEGER REFERENCES users(id),
        expires_at  TIMESTAMPTZ NOT NULL,
        used_at     TIMESTAMPTZ,
        revoked_at  TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS password_links_user ON password_links (user_id);
      ALTER TABLE password_links ENABLE ROW LEVEL SECURITY;
    `,
  },
  {
    version: 7,
    sql: `
      /* A sales report: one uploaded settlement PDF from the seller's
         software, read by a parser (format + version), checked against its
         own printed totals, reviewed, then confirmed. Its header is kept
         word for word in parsed. Money is in cents. Drafts that are not
         wanted are discarded, never deleted. */
      CREATE TABLE IF NOT EXISTS sales_reports (
        id                    SERIAL PRIMARY KEY,
        warehouse_id          INTEGER NOT NULL REFERENCES warehouses(id),
        status                TEXT NOT NULL CHECK (status IN ('draft', 'confirmed', 'discarded')),
        format                TEXT NOT NULL,
        format_version        INTEGER NOT NULL,
        report_date           DATE,
        report_label          TEXT NOT NULL DEFAULT '',
        supplier_name         TEXT NOT NULL DEFAULT '',
        seller_name           TEXT NOT NULL DEFAULT '',
        split_pct             NUMERIC,
        gross_cents           BIGINT NOT NULL DEFAULT 0,
        units                 INTEGER NOT NULL DEFAULT 0,
        orders                INTEGER NOT NULL DEFAULT 0,
        supplier_payout_cents BIGINT NOT NULL DEFAULT 0,
        seller_share_cents    BIGINT NOT NULL DEFAULT 0,
        generated_on          DATE,
        checks_passed         BOOLEAN NOT NULL DEFAULT false,
        file_sha256           TEXT NOT NULL DEFAULT '',
        parsed                JSONB NOT NULL,
        created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by            INTEGER REFERENCES users(id),
        confirmed_at          TIMESTAMPTZ,
        confirmed_by          INTEGER REFERENCES users(id),
        discarded_at          TIMESTAMPTZ,
        discarded_by          INTEGER REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS sales_reports_warehouse ON sales_reports (warehouse_id, report_date DESC);

      /* One row per order line, every printed field kept. status: pending
         (draft), sold (counted), duplicate (already counted in an earlier
         report), skipped. order_id is stored without the "..." the PDF adds
         when it cuts one off; order_id_truncated says so. channel is read
         from the order ID's shape (channel_source says how). */
      CREATE TABLE IF NOT EXISTS sale_lines (
        id                   SERIAL PRIMARY KEY,
        report_id            INTEGER NOT NULL REFERENCES sales_reports(id),
        line_no              INTEGER NOT NULL,
        sold_on              DATE,
        order_id             TEXT NOT NULL DEFAULT '',
        order_id_truncated   BOOLEAN NOT NULL DEFAULT false,
        channel              TEXT,
        channel_source       TEXT NOT NULL DEFAULT '',
        listing_name         TEXT NOT NULL DEFAULT '',
        listing_key          TEXT NOT NULL DEFAULT '',
        qty                  INTEGER NOT NULL,
        unit_price_cents     BIGINT NOT NULL,
        gross_cents          BIGINT NOT NULL,
        supplier_share_cents BIGINT NOT NULL,
        seller_share_cents   BIGINT NOT NULL,
        product_id           INTEGER REFERENCES products(id),
        status               TEXT NOT NULL DEFAULT 'pending'
                             CHECK (status IN ('pending', 'sold', 'duplicate', 'skipped')),
        UNIQUE (report_id, line_no)
      );
      CREATE INDEX IF NOT EXISTS sale_lines_product ON sale_lines (product_id, sold_on);
      CREATE INDEX IF NOT EXISTS sale_lines_order ON sale_lines (order_id);
      /* An order is counted once, ever. */
      CREATE UNIQUE INDEX IF NOT EXISTS sale_lines_order_once
        ON sale_lines (order_id) WHERE status = 'sold' AND NOT order_id_truncated AND order_id <> '';

      /* The matching memory: a listing name, cleaned (key), and the product
         it is. Many names can point at one product; a name points at one. */
      CREATE TABLE IF NOT EXISTS listing_names (
        id          SERIAL PRIMARY KEY,
        key         TEXT NOT NULL UNIQUE,
        example     TEXT NOT NULL,
        product_id  INTEGER NOT NULL REFERENCES products(id),
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by  INTEGER REFERENCES users(id),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_by  INTEGER REFERENCES users(id)
      );

      ALTER TABLE movements ADD COLUMN IF NOT EXISTS report_id INTEGER REFERENCES sales_reports(id);
      CREATE INDEX IF NOT EXISTS movements_report ON movements (report_id);

      ALTER TABLE sales_reports ENABLE ROW LEVEL SECURITY;
      ALTER TABLE sale_lines    ENABLE ROW LEVEL SECURITY;
      ALTER TABLE listing_names ENABLE ROW LEVEL SECURITY;
    `,
  },
  {
    /* Products counted by the piece (pods). A product with a piece_name keeps
       its stock in pieces; pack_size is how many come in a pack it is supplied
       in. A delivery line keeps what was typed (packs × pack size) beside the
       pieces it adds. A listing name says how many pieces one sale takes, and
       each sale line keeps the number it was counted with. Nothing existing
       changes meaning: no piece_name means whole units, 1 per sale. */
    version: 8,
    sql: `
      ALTER TABLE products ADD COLUMN IF NOT EXISTS piece_name TEXT;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS pack_size INTEGER CHECK (pack_size IS NULL OR pack_size >= 1);
      ALTER TABLE movements ADD COLUMN IF NOT EXISTS packs INTEGER;
      ALTER TABLE movements ADD COLUMN IF NOT EXISTS pack_size INTEGER;
      ALTER TABLE listing_names ADD COLUMN IF NOT EXISTS pieces_per_sale INTEGER NOT NULL DEFAULT 1 CHECK (pieces_per_sale >= 1);
      ALTER TABLE sale_lines ADD COLUMN IF NOT EXISTS pieces_per_sale INTEGER NOT NULL DEFAULT 1 CHECK (pieces_per_sale >= 1);
    `,
  },
  {
    /* The starting list says which products are counted by the piece. Applied
       only to a product still counted in whole units with no stock history, so
       no recorded number changes meaning: on a database already in use this
       finds nothing to do, and a fresh one (a test copy) starts the same way
       the live one is set up. */
    version: 9,
    sql: `SELECT 1;`,
    run: async (tx) => {
      for (const p of SAMPLE_PRODUCTS) {
        if (!p.pieceName) continue;
        const rows = await tx<{ id: number }[]>`
          UPDATE products SET piece_name = ${p.pieceName}, pack_size = ${p.packSize ?? null}
          WHERE upper(model_number) = upper(${p.modelNumber}) AND piece_name IS NULL AND archived_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM movements m WHERE m.product_id = products.id)
          RETURNING id
        `;
        for (const r of rows) {
          await logActivity(tx, {
            userId: null,
            entity: "product",
            entityId: r.id,
            action: "edited",
            before: { piece_name: null, pack_size: null },
            after: { piece_name: p.pieceName, pack_size: p.packSize ?? null },
          });
        }
      }
    },
  },
  {
    /* Companies are the parties: one supplies, one sells. People belong to a
       company, so who is who never has to be picked. Every company named in
       People becomes a row (its role is set once on People); users.company
       stays as the name shown. A sales report records which company sold and
       which supplied. A wire is money from one company to the other, with its
       PDF as a files row. users_backup_v10 holds the users table as it was. */
    version: 10,
    sql: `
      CREATE TABLE IF NOT EXISTS users_backup_v10 AS SELECT * FROM users;
      ALTER TABLE users_backup_v10 ENABLE ROW LEVEL SECURITY;

      CREATE TABLE IF NOT EXISTS companies (
        id          SERIAL PRIMARY KEY,
        name        TEXT NOT NULL,
        role        TEXT CHECK (role IN ('supplier', 'seller')),
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by  INTEGER REFERENCES users(id),
        archived_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX IF NOT EXISTS companies_name ON companies (lower(name));
      ALTER TABLE companies ENABLE ROW LEVEL SECURITY;

      ALTER TABLE users ADD COLUMN IF NOT EXISTS company_id INTEGER REFERENCES companies(id);
      INSERT INTO companies (name)
        SELECT DISTINCT ON (lower(trim(company))) trim(company) FROM users
        WHERE trim(company) <> '' ORDER BY lower(trim(company)), id
        ON CONFLICT DO NOTHING;
      UPDATE users u SET company_id = c.id FROM companies c
        WHERE u.company_id IS NULL AND lower(trim(u.company)) = lower(c.name);

      ALTER TABLE sales_reports ADD COLUMN IF NOT EXISTS seller_company_id INTEGER REFERENCES companies(id);
      ALTER TABLE sales_reports ADD COLUMN IF NOT EXISTS supplier_company_id INTEGER REFERENCES companies(id);

      CREATE TABLE IF NOT EXISTS wires (
        id              SERIAL PRIMARY KEY,
        from_company_id INTEGER NOT NULL REFERENCES companies(id),
        to_company_id   INTEGER NOT NULL REFERENCES companies(id),
        amount_cents    BIGINT NOT NULL CHECK (amount_cents > 0),
        sent_on         DATE NOT NULL,
        confirmation    TEXT NOT NULL DEFAULT '',
        note            TEXT NOT NULL DEFAULT '',
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by      INTEGER REFERENCES users(id),
        voided_at       TIMESTAMPTZ,
        voided_by       INTEGER REFERENCES users(id),
        void_reason     TEXT
      );
      CREATE INDEX IF NOT EXISTS wires_parties ON wires (from_company_id, to_company_id);
      ALTER TABLE wires ENABLE ROW LEVEL SECURITY;
    `,
  },
  {
    /* The balance is a ledger. A wire was one kind of entry; an expense is the
       other: money one side covered for both (rent), a return, a refund, any
       charge or credit. Both live in wires so the balance has one list.
       kind 'payment' means money moved; 'expense' means it did not, and only
       the balance moves. Direction is from_company -> to_company, the same as
       a wire: seller to supplier lowers what the seller owes, supplier to
       seller raises it. reason says what it is for; period_from/period_to
       the time it covers (rent for October). wires_backup_v11 holds the table
       as it was. */
    version: 11,
    sql: `
      CREATE TABLE IF NOT EXISTS wires_backup_v11 AS SELECT * FROM wires;
      ALTER TABLE wires_backup_v11 ENABLE ROW LEVEL SECURITY;
      ALTER TABLE wires ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment', 'expense'));
      ALTER TABLE wires ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '';
      ALTER TABLE wires ADD COLUMN IF NOT EXISTS period_from DATE;
      ALTER TABLE wires ADD COLUMN IF NOT EXISTS period_to DATE;
    `,
  },
  {
    /* Master SKUs. A product can sit under a master (master_id): the models
       of one thing sold under one listing (Vertuo Next in four colours,
       Magnifica Evo in four models). What is sent goes to the exact model;
       a sale that names the model goes to the model, one that does not goes
       to the master. Stock is counted on the master: everything under it
       together. One level only: a master has no master. products_backup_v12
       holds the table as it was. */
    version: 12,
    sql: `
      CREATE TABLE IF NOT EXISTS products_backup_v12 AS SELECT * FROM products;
      ALTER TABLE products_backup_v12 ENABLE ROW LEVEL SECURITY;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS master_id INTEGER REFERENCES products(id);
      CREATE INDEX IF NOT EXISTS products_master ON products (master_id) WHERE master_id IS NOT NULL;
    `,
  },
  {
    /* A refund is shared. share_pct is the part of a ledger entry the supplier
       carries (a refund split 50/50 is 50); null means all of it. Only that
       part moves the balance. wires_backup_v13 holds the table as it was. */
    version: 13,
    sql: `
      CREATE TABLE IF NOT EXISTS wires_backup_v13 AS SELECT * FROM wires;
      ALTER TABLE wires_backup_v13 ENABLE ROW LEVEL SECURITY;
      ALTER TABLE wires ADD COLUMN IF NOT EXISTS share_pct SMALLINT CHECK (share_pct BETWEEN 0 AND 100);
    `,
  },
  {
    /* The report inbox: the seller's software sends a sales report PDF
       straight here, and it waits as a draft like any upload. Each key files
       into one warehouse. Only a hash of the key is kept; the key itself is
       shown once. A key is turned off, never deleted. A new table, nothing
       existing changes. */
    version: 14,
    sql: `
      CREATE TABLE IF NOT EXISTS inbox_keys (
        id SERIAL PRIMARY KEY,
        warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
        name TEXT NOT NULL DEFAULT '',
        key_hash TEXT NOT NULL UNIQUE,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_used_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ
      );
      ALTER TABLE inbox_keys ENABLE ROW LEVEL SECURITY;
    `,
  },
  {
    /* A bundle's size is typed on every report, never carried over. Until it
       is, a line waiting for review holds 0. A counted line (sold, duplicate,
       skipped) must still have a size of at least 1, so the database itself
       refuses to count a bundle sale nobody sized. Only the rule changes. */
    version: 15,
    sql: `
      ALTER TABLE sale_lines DROP CONSTRAINT IF EXISTS sale_lines_pieces_per_sale_check;
      ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_pieces_per_sale_check
        CHECK (pieces_per_sale >= 1 OR (pieces_per_sale = 0 AND status = 'pending'));
    `,
  },
  {
    /* An order is sold once and refunded once. The refund of an order sits
       beside its sale with the same order number, so "counted once" now holds
       for sales (qty above 0) and, separately, for refunds. */
    version: 16,
    sql: `
      DROP INDEX IF EXISTS sale_lines_order_once;
      CREATE UNIQUE INDEX IF NOT EXISTS sale_lines_order_once ON sale_lines (order_id)
        WHERE status = 'sold' AND NOT order_id_truncated AND order_id <> '' AND qty > 0;
    `,
  },
];

async function migrate(sql: Sql): Promise<void> {
  await sql`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
  const row = await sql<{ value: string }[]>`SELECT value FROM meta WHERE key = 'schema_version'`;
  const current = row.length ? Number(row[0].value) : 0;
  if (current >= SCHEMA_VERSION) return;

  await sql.begin(async (tx) => {
    /* Two server instances can start at the same moment. The lock makes the
       second wait, and the re-read makes it skip what the first just did. */
    await tx`SELECT pg_advisory_xact_lock(4242001)`;
    const again = await tx<{ value: string }[]>`SELECT value FROM meta WHERE key = 'schema_version'`;
    const current = again.length ? Number(again[0].value) : 0;
    if (current >= SCHEMA_VERSION) return;
    for (const m of MIGRATIONS) {
      if (m.version <= current) continue;
      await tx.unsafe(m.sql);
      if (m.run) await m.run(tx);
    }
    await tx.unsafe(
      `INSERT INTO meta (key, value) VALUES ('schema_version', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [String(SCHEMA_VERSION)],
    );
  });
}

/**
 * The database, with the schema brought up to date first. Every query in the
 * app goes through this.
 */
export async function db(): Promise<Sql> {
  /* Every page that touches the database is rendered per request, never at
     build time: the data is live, and the build must not need the database. */
  await connection();
  const sql = pool();
  if (!g.__wosReady) {
    g.__wosReady = migrate(sql).catch((e) => {
      g.__wosReady = undefined; // let the next request try again
      throw e;
    });
  }
  await g.__wosReady;
  return sql;
}

// -------------------------------------------------------------- activity ----

export type Tx = postgres.TransactionSql;

/** Record a change. Call it inside the same transaction as the change itself. */
export async function logActivity(
  tx: Tx,
  entry: {
    userId: number | null;
    entity: string;
    entityId: number | null;
    action: string;
    before?: unknown;
    after?: unknown;
  },
): Promise<void> {
  await tx`
    INSERT INTO activity (user_id, entity, entity_id, action, before, after)
    VALUES (${entry.userId}, ${entry.entity}, ${entry.entityId}, ${entry.action},
            ${entry.before === undefined ? null : tx.json(entry.before as postgres.JSONValue)},
            ${entry.after === undefined ? null : tx.json(entry.after as postgres.JSONValue)})
  `;
}
