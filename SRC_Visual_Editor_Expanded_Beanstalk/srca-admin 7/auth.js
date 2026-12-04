// Provide local prototype staff authentication. The combined production application uses Cognito
// instead.
const fs = require('node:fs');
const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

const token = () => randomBytes(32).toString('hex');
// Initialize local-only staff authentication and session tracking.
function createAuth(file) {
    if (!fs.existsSync(file)) {
        const credentials = ['admin', 'editor', 'viewer'].map(role => {
            const password = randomBytes(18).toString('base64url');
            const salt = randomBytes(16).toString('hex');
            console.log(`Local demo: ${role} | password: ${password}`);
            return { role, salt, hash: scryptSync(password, salt, 64).toString('hex') };
        });
        fs.writeFileSync(file, JSON.stringify(credentials, null, 2), { mode: 0o600, flag: 'wx' });
    }
    let accounts = JSON.parse(fs.readFileSync(file, 'utf8')).map(account => ({
        ...account,
        username: account.username ?? account.role,
        name: account.name ?? account.username ?? account.role,
        email: account.email ?? '',
        active: account.active ?? true
    }));
    const sessions = new Map();
    let attempts = 0;
    let resetAt = 0;
    // Limit repeated local sign-in attempts.
    function allowAttempt() {
        if (Date.now() >= resetAt) {
            attempts = 0;
            resetAt = Date.now() + 60_000;
        }
        return ++attempts <= 20;
    }
    function lookup(map, id) {
        const item = map.get(id);
        if (item && item.expires > Date.now()) return item;
        map.delete(id);
    }
    const cleanup = setInterval(() => {
        for (const id of sessions.keys()) lookup(sessions, id);
    }, 60_000);
    cleanup.unref();
    function sessionId(req) {
        return /(?:^|;\s*)srca_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    }
    function cookie(res, id, age) {
        res.setHeader('Set-Cookie', `srca_session=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}`);
    }
    return {
        session(req) { return lookup(sessions, sessionId(req)); },
        listStaff() {
            return accounts.map(({ username, name, email, role, active }) => ({ username, name, email, role, active }));
        },
        updateStaff(actor, data, json) {
            const account = accounts.find(item => item.username === data?.username);
            if (!account) return json(404, { error: 'Staff account not found.' });
            const name = typeof data.name === 'string' ? data.name.trim() : '';
            const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
            if (!name || name.length > 120 || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
                || !['admin', 'editor', 'viewer'].includes(data.role) || typeof data.active !== 'boolean') {
                return json(400, { error: 'Check the name, email, role, and account status.' });
            }
            const accessChanged = account.role !== data.role || account.active !== data.active;
            if (actor.username === account.username && accessChanged) {
                return json(409, { error: 'You can edit your profile. Another admin must change your access.' });
            }
            const updated = { ...account, name, email, role: data.role, active: data.active };
            const next = accounts.map(item => item === account ? updated : item);
            fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 });
            fs.renameSync(file + '.tmp', file);
            accounts = next;
            if (accessChanged) {
                for (const [id, session] of sessions) {
                    if (session.username === account.username) sessions.delete(id);
                }
            }
            return json(200, { username: account.username });
        },
        async handle(req, res, route, body, json) {
            if (route === '/api/auth/logout') {
                sessions.delete(sessionId(req));
                cookie(res, '', 0);
                return json(200, {});
            }
            if (!allowAttempt()) return json(429, { error: 'Too many sign-in attempts. Try again in a minute.' });
            const data = await body(req);
            const account = accounts.find(item => item.username === data?.username);
            const candidate = account || accounts[0];
            const password = typeof data?.password === 'string' ? data.password.slice(0, 256) : '';
            const matched = timingSafeEqual(scryptSync(password, candidate.salt, 64), Buffer.from(candidate.hash, 'hex'));
            if (!account?.active || !matched) return json(401, { error: 'Invalid username or password.' });
            const { role } = account;
            sessions.delete(sessionId(req));
            const id = token();
            sessions.set(id, { role, username: account.username, expires: Date.now() + 14_400_000 });
            cookie(res, id, 14_400);
            return json(200, { role });
        }
    };
}
module.exports = { createAuth };
