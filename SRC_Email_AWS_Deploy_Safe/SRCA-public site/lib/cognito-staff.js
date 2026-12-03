// Perform the OAuth authorization-code exchange and look up active staff permissions before granting
// application access.
const { createHash, randomBytes } = require('node:crypto');
// Construct the login flow using the configured Cognito client and staff database.
function createCognitoStaff({ domain, clientId, clientSecret, callbackUrl, db }) {
    const origin = new URL(domain);
    if (origin.protocol !== 'https:' || !origin.hostname.endsWith('.auth.us-east-2.amazoncognito.com')) {
        throw new Error('Use the SRCA Cognito HTTPS domain in Ohio.');
    }
    function begin() {
        const state = randomBytes(32).toString('base64url');
        const verifier = randomBytes(32).toString('base64url');
        const url = new URL('/oauth2/authorize', origin);
        url.search = new URLSearchParams({
            client_id: clientId,
            redirect_uri: callbackUrl,
            response_type: 'code',
            scope: 'openid email',
            state,
            code_challenge_method: 'S256',
            code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        });
        return { url, state, verifier };
    }
    // The caller must consume the browser's short-lived login state before calling.
    async function finish({ code, state, pending }) {
        if (typeof code !== 'string' || !code || !pending || state !== pending.state) {
            console.warn('Cognito sign-in: missing or expired browser login state, or missing authorization code.');
            return null;
        }
        const response = await fetch(new URL('/oauth2/token', origin), {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
            headers: {
                Authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
            },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                redirect_uri: callbackUrl,
                code,
                code_verifier: pending.verifier,
            }),
        });
        if (!response.ok) {
            const { error } = await response.json().catch(() => ({}));
            const knownErrors = ['invalid_client', 'invalid_grant', 'invalid_request', 'unauthorized_client'];
            console.warn('Cognito sign-in: token exchange failed', response.status, knownErrors.includes(error) ? error : '');
            return null;
        }
        const { access_token: accessToken } = await response.json();
        if (typeof accessToken !== 'string' || !accessToken)
            return null;
        const profile = await fetch(new URL('/oauth2/userInfo', origin), {
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
            headers: { Authorization: 'Bearer ' + accessToken },
        });
        if (!profile.ok) {
            console.warn('Cognito sign-in: user profile request failed', profile.status);
            return null;
        }
        const { sub } = await profile.json();
        if (typeof sub !== 'string' || !sub)
            return null;
        const staff = await findStaff(sub);
        if (!staff)
            console.warn('Cognito sign-in: no active PostgreSQL staff record matches this user.');
        return staff;
    }
    async function findStaff(sub) {
        const [staff] = await db.all(`SELECT staff_ref, auth_subject, email, first_name, last_name, role_code, field_app_access
       FROM srca.staff_accounts WHERE auth_subject = ? AND account_status = 'active'`, [sub]);
        return staff ?? null;
    }
    return { begin, finish, findStaff };
}
module.exports = { createCognitoStaff };
