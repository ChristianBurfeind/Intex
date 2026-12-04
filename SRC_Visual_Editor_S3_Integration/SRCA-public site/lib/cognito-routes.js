// Bridge Cognito login and logout to the shared staff session. Production requires HTTPS and
// persistent session storage.
const { createPostgresStore, createMemoryStore } = require('./cognito-session-store');
const { createCognitoStaff } = require('./cognito-staff');
// Register the shared sign-in flow and choose the session store for the deployment environment.
function mountCognito(router, db) {
    const production = process.env.NODE_ENV === 'production';
    if (!process.env.SRCA_COGNITO_SECRET || (production && !process.env.SRCA_COGNITO_CALLBACK))
        return;
    if (!db.postgres)
        throw new Error('Cognito sign-in requires PostgreSQL.');
    const { client_secret: clientSecret } = JSON.parse(process.env.SRCA_COGNITO_SECRET);
    if (!clientSecret)
        throw new Error('Missing Cognito client secret.');
    if (clientSecret === process.env.SRCA_COGNITO_CLIENT_ID) {
        throw new Error('Cognito Client ID was entered as the Client secret. Copy Client secret from the Cognito app client.');
    }
    const callbackUrl = process.env.SRCA_COGNITO_CALLBACK || 'http://localhost:3003/auth/callback';
    const callback = new URL(callbackUrl);
    const secure = callback.protocol === 'https:';
    if (production && !secure)
        throw new Error('Production Cognito callback must use HTTPS.');
    const logoutUrl = new URL('/logout', process.env.SRCA_COGNITO_DOMAIN);
    logoutUrl.searchParams.set('client_id', process.env.SRCA_COGNITO_CLIENT_ID);
    logoutUrl.searchParams.set('logout_uri', new URL('/', callback).href);
    const cognito = createCognitoStaff({
        domain: process.env.SRCA_COGNITO_DOMAIN,
        clientId: process.env.SRCA_COGNITO_CLIENT_ID,
        clientSecret, callbackUrl, db,
    });
    const pending = production ? createPostgresStore(db, 'login') : createMemoryStore();
    const sessions = production ? createPostgresStore(db, 'staff') : createMemoryStore();
    function cookieId(req, name) {
        return req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + name + '=([a-f0-9]{64})(?:;|$)'))?.[1];
    }
    function cookie(res, name, id, maxAge) {
        res.cookie(name, id, { path: '/', httpOnly: true, secure, sameSite: 'lax', maxAge });
    }
    router.get('/auth/login', async (req, res) => {
        const flow = cognito.begin();
        const destination = req.query.app === 'field' ? '/field/?signed-in=1' : '/admin';
        await pending.delete(cookieId(req, 'srca_login'));
        cookie(res, 'srca_login', await pending.remember({
            state: flow.state,
            verifier: flow.verifier,
            destination
        }, 300000), 300000);
        res.set('Cache-Control', 'no-store').redirect(303, flow.url.href);
    });
    router.get('/auth/callback', async (req, res) => {
        res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        const id = cookieId(req, 'srca_login');
        const flow = await pending.consume(id);
        cookie(res, 'srca_login', '', 0);
        const staff = await cognito.finish({ ...req.query, pending: flow });
        if (!staff)
            return res.status(403).send('Staff sign-in failed. Return to the app and try again.');
        if (flow.destination.startsWith('/field/') && !staff.field_app_access) {
            return res.status(403).send('Field app access is required.');
        }
        await sessions.delete(cookieId(req, 'srca_staff'));
        cookie(res, 'srca_staff', await sessions.remember(staff.auth_subject, 14400000), 14400000);
        return res.redirect(303, flow.destination);
    });
    router.use(async (req, res, next) => {
        req.cognitoEnabled = true;
        req.cognitoOrigin = callback.origin;
        const id = cookieId(req, 'srca_staff');
        if (req.path === '/staff-login' && req.method === 'GET')
            return res.redirect(303, '/auth/login');
        if (req.path === '/api/auth/logout' && req.method === 'POST') {
            const origin = req.get('Origin');
            const sameOrigin = req.get('Sec-Fetch-Site') === 'same-origin';
            const localAlias = callback.hostname === 'localhost' && !secure
                && origin === 'http://127.0.0.1:' + callback.port;
            if (origin !== callback.origin && !(sameOrigin && (!origin || localAlias))) {
                return res.status(403).json({ error: 'Open the admin portal at ' + callback.origin + ' to sign out.' });
            }
            await sessions.delete(id);
            cookie(res, 'srca_staff', '', 0);
            return res.set('Cache-Control', 'no-store').json({ redirectTo: logoutUrl.href });
        }
        const needsStaff = /^\/(?:admin|editor-photo|editor-s3-photo|api\/(?:admin|contacts|staff))(?:\/|$)/.test(req.path)
            || req.path === '/field/api/staff-session';
        if (needsStaff) {
            const subject = await sessions.get(id);
            if (subject)
                req.cognitoStaff = await cognito.findStaff(subject);
        }
        next();
    });
}
module.exports = { mountCognito };
