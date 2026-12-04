// Mount the public site, staff portal and field app on one Express process. Production startup uses
// the existing database secret and Cognito configuration.
const express = require('express');
const production = process.env.NODE_ENV === 'production';
if (production) {
    if (!process.env.SRCA_DATABASE_SECRET)
        throw new Error('Set SRCA_DATABASE_SECRET for production.');
    process.env.DB_CA_FILE ||= '/etc/pki/srca/aurora-us-east-2.pem';
}
require('./lib/database-secret').configureDatabase();
const { makeApp } = require('./index');
const db = require('./lib/db');
const { handleAdmin } = require('../srca-admin 7/server');
const field = require('../SRCA_Field_App/server');
// Reserve admin asset paths so they are dispatched to the staff portal instead of the public site.
const adminAssets = new Set([
    '/app.js', '/style.css', '/logo.png', '/banner.webp', '/login.js',
    '/staff.js', '/content-editor.js', '/listings-admin.js', '/field-review.js',
    '/report-editor.js', '/report-fields.js', '/public-photos.js',
]);
const adminPaths = /^\/(?:admin|editor-photo|editor-s3-photo|api\/(?:admin|auth|contacts|staff))(?:\/|$)/;
const router = express.Router();
if (production && (!process.env.SRCA_COGNITO_SECRET || !process.env.SRCA_COGNITO_CALLBACK)) {
    router.use((req, res, next) => {
        if (req.path.startsWith('/auth/') || req.path === '/staff-login' ||
            req.path === '/field' || req.path.startsWith('/field/') || adminPaths.test(req.path)) {
            return res.status(503).send('Staff sign-in is being configured.');
        }
        next();
    });
}
// Register shared Cognito routes before staff and field requests are dispatched.
require('./lib/cognito-routes').mountCognito(router, db);
router.get(/^\/field$/, (req, res, next) => {
    if (req.path.endsWith('/'))
        return next();
    return res.redirect(308, '/field/');
});
// Mount the field app at its existing service-worker scope.
router.use('/field', field.app);
router.use((req, res, next) => {
    if (req.path === '/staff-login' || adminPaths.test(req.path) || adminAssets.has(req.path)) {
        return handleAdmin(req, res).catch(next);
    }
    return next();
});
const port = Number(process.env.PORT || 3003);
const host = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
const server = makeApp({ combinedRouter: router }).listen(port, host, () => {
    console.log('SR&C combined preview: http://localhost:' + server.address().port);
});
process.on('SIGTERM', () => server.close(() => Promise.all([db.close(), field.close()])));
