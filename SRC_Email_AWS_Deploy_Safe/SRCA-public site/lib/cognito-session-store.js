// Persist login state and staff sessions in PostgreSQL; use the memory adapter only for non-production
// development.
const { createHash, randomBytes } = require('node:crypto');
const hash = id => createHash('sha256').update(id).digest('hex');
// Use persistent database-backed session state so scaling or restarting the server does not invalidate
// every login.
function createPostgresStore(db, kind) {
    return {
        async remember(value, ttl) {
            const id = randomBytes(32).toString('hex');
            await db.run('DELETE FROM srca.cognito_sessions WHERE expires_at <= now()');
            await db.run('INSERT INTO srca.cognito_sessions (token_hash, kind, data, expires_at) VALUES (?, ?, ?, ?)', [hash(id),
                kind,
            JSON.stringify(value),
            new Date(Date.now() + ttl)]);
            return id;
        },
        async delete(id) {
            if (id)
                await db.run('DELETE FROM srca.cognito_sessions WHERE token_hash = ? AND kind = ?', [hash(id), kind]);
        },
        async consume(id) {
            if (!id)
                return;
            const [row] = await db.all('DELETE FROM srca.cognito_sessions WHERE token_hash = ? AND kind = ? AND expires_at > now() RETURNING data', [hash(id),
                kind]);
            return row?.data;
        },
        async get(id) {
            if (!id)
                return;
            const [row] = await db.all('SELECT data FROM srca.cognito_sessions WHERE token_hash = ? AND kind = ? AND expires_at > now()', [hash(id),
                kind]);
            return row?.data;
        },
    };
}
// Keep temporary development sessions in process memory.
function createMemoryStore() {
    const entries = new Map();
    return {
        remember(value, ttl) {
            const id = randomBytes(32).toString('hex');
            entries.set(id, { value, expires: Date.now() + ttl });
            setTimeout(() => entries.delete(id), ttl).unref();
            return id;
        },
        get(id) {
            const entry = entries.get(id);
            if (entry?.expires > Date.now())
                return entry.value;
        },
        delete(id) { entries.delete(id); },
        consume(id) {
            const value = this.get(id);
            this.delete(id);
            return value;
        },
    };
}
module.exports = { createPostgresStore, createMemoryStore };
