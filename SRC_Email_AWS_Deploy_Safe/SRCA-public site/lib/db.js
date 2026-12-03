// Provide a common query interface for Aurora PostgreSQL and the local SQLite development database.
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const usePostgres = Boolean(process.env.DATABASE_URL || process.env.DB_HOST);
let pool;
let local;
let localFile;
// A private SQLite file lets classmates run the site immediately. In production
// require the shared PostgreSQL database so submissions survive Beanstalk scaling.
if (usePostgres) {
    const tls = process.env.DB_SSL === "true"
        ? {
            rejectUnauthorized: true,
            ...(process.env.DB_CA_FILE && {
                ca: fs.readFileSync(process.env.DB_CA_FILE, "utf8"),
            }),
        }
        : undefined;
    const connection = process.env.DATABASE_URL
        ? { connectionString: process.env.DATABASE_URL, ssl: tls }
        : {
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT || 5432),
            database: process.env.DB_NAME,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            ssl: tls,
        };
    pool = require("knex")({
        client: "pg",
        connection,
        searchPath: ["srca", "pg_catalog"],
        pool: { min: 0, max: 8 },
    });
}
else {
    if (process.env.NODE_ENV === "production")
        throw new Error("Configure PostgreSQL for production.");
    const { DatabaseSync } = require("node:sqlite");
    localFile =
        process.env.LOCAL_DB || path.join(root, "data", "public-site.sqlite");
    fs.mkdirSync(path.dirname(localFile), { recursive: true });
    local = new DatabaseSync(localFile);
    local.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
}
function adapter(pg, sqlite) {
    const bind = (values) => values.map((v) => (typeof v === "boolean" ? Number(v) : v));
    return {
        all: async (sql, values = []) => pg
            ? (await pg.raw(sql, values)).rows
            : sqlite.prepare(sql).all(...bind(values)),
        run: async (sql, values = []) => pg ? pg.raw(sql, values) : sqlite.prepare(sql).run(...bind(values)),
        exec: async (sql) => (pg ? pg.raw(sql) : sqlite.exec(sql)),
    };
}
const db = adapter(pool, local);
let queue = Promise.resolve();
db.transaction = async (task) => {
    if (pool)
        return pool.transaction((trx) => task(adapter(trx)));
    // Serialize local writers. The callback uses a separate connection so page
    // reads on the main connection never see an unfinished submission.
    const next = queue.then(async () => {
        const { DatabaseSync } = require("node:sqlite");
        const conn = new DatabaseSync(localFile);
        conn.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
        try {
            const result = await task(adapter(null, conn));
            conn.exec("COMMIT");
            return result;
        }
        catch (error) {
            conn.exec("ROLLBACK");
            throw error;
        }
        finally {
            conn.close();
        }
    });
    queue = next.catch(() => { });
    return next;
};
db.initialize = async () => db.transaction(async (tx) => {
    for (const name of ["schema", "seed"]) {
        await tx.exec(fs.readFileSync(path.join(root, "db", name + ".sql"), "utf8"));
    }
    // Upgrade existing local SQLite previews without rebuilding their data.
    const columns = await tx.all("PRAGMA table_info(inquiries)");
    if (!columns.some(column => column.name === "submitted_details")) {
        await tx.exec("ALTER TABLE inquiries ADD COLUMN submitted_details text");
    }
});
db.claimSubmission = async (tx, ref) => {
    const rows = await tx.all("INSERT INTO public_submission_receipts(submission_ref,received_at) VALUES (?,?) ON CONFLICT DO NOTHING RETURNING submission_ref", [ref,
        new Date().toISOString()]);
    return rows.length === 1;
};
db.close = async () => (pool ? pool.destroy() : local.close());
db.postgres = usePostgres;
module.exports = db;
