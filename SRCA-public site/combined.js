const express = require('express');
const {makeApp} = require('./index');
const db = require('./lib/db');
const {handleAdmin} = require('../srca-admin 7/server');
const field = require('../SRCA_Field_App/server');

const adminAssets = new Set([
  '/app.js', '/style.css', '/logo.png', '/banner.webp', '/login.js',
  '/staff.js', '/content-editor.js', '/listings-admin.js', '/field-review.js',
]);
const adminPaths = /^\/(?:admin|editor-photo|api\/(?:admin|auth|contacts|staff))(?:\/|$)/;
const router = express.Router();
router.get(/^\/field$/, (req, res, next) => {
  if (req.path.endsWith('/')) return next();
  return res.redirect(308, '/field/');
});
router.use('/field', field.app);
router.use((req, res, next) => {
  if (req.path === '/staff-login' || adminPaths.test(req.path) || adminAssets.has(req.path)) {
    return handleAdmin(req, res).catch(next);
  }
  return next();
});

const port = Number(process.env.PORT || 3003);
const server = makeApp({combinedRouter:router}).listen(port, '127.0.0.1', () => {
  console.log('SRCA combined preview: http://localhost:'+server.address().port);
});
process.on('SIGTERM', () => server.close(() => Promise.all([db.close(),field.close()])));
