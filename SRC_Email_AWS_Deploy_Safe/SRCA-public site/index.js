// Build the public Express application, register EJS views and public routes, and start the standalone
// server when requested.
const express = require("express");
const path = require("node:path");
const db = require("./lib/db");
const { router, notFound } = require("./routes/public");
const reports = require("./routes/reports");
function makeApp({ adminRouter, fieldRouter, combinedRouter } = {}) {
    const app = express();
    app.disable("x-powered-by");
    if (combinedRouter) {
        app.use(combinedRouter);
        app.locals.portal = "/admin";
        app.locals.fieldApp = "/field/";
    }
    const hops = Number(process.env.TRUST_PROXY_HOPS || 0);
    if (hops)
        app.set("trust proxy", hops);
    app.set("view engine", "ejs");
    app.set("views", path.join(__dirname, "views"));
    app.use((req, res, next) => {
        res.set({
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin",
            "Content-Security-Policy": "default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' https://unpkg.com; img-src 'self' data: https://tile.openstreetmap.org https://unpkg.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        });
        next();
    });
    app.use(express.static(path.join(__dirname, "public"), { index: false, maxAge: 0 }));
    // Bound public form parsing independently of the field app JSON upload limit.
    app.use(express.urlencoded({ extended: false, limit: "36kb", parameterLimit: 70 }));
    // Team routers own their authentication, permissions and middleware.
    if (adminRouter) {
        app.use("/admin", adminRouter);
        app.locals.portal = "/admin";
    }
    if (fieldRouter) {
        app.use("/field", fieldRouter);
        app.locals.fieldApp = "/field";
    }
    // Liveness confirms the process is responding; readiness separately checks the database.
    app.get("/health/live", (_req, res) => res.json({ status: "ok" }));
    app.get("/health/ready", async (_req, res) => {
        try {
            await db.all("SELECT profile_key FROM organization_profile LIMIT 1");
            res.json({ status: "ready" });
        }
        catch {
            res.status(503).json({ status: "unavailable" });
        }
    });
    app.use(router);
    app.use("/team-reports", reports);
    app.use((req, res) => notFound(res));
    app.use((err, req, res, next) => {
        if (res.headersSent)
            return next(err);
        console.error("Request failed", err.name, err.code || "");
        res
            .status(err.status || 500)
            .type("html")
            .send('<!doctype html><html lang="en"><title>Request unavailable</title><main><h1>We could not complete your request</h1><p>Please try again or email solomonriseandcare@gmail.com.</p><a href="/">Return home</a></main></html>');
    });
    return app;
}
async function start() {
    if (!db.postgres)
        await db.initialize();
    const server = makeApp().listen(process.env.PORT || 3000, () => console.log("SRCA public site is listening on port " + (process.env.PORT || 3000)));
    process.on("SIGTERM", () => server.close(() => db.close()));
}
if (require.main === module)
    start().catch((err) => {
        console.error(err.message);
        process.exitCode = 1;
    });
module.exports = { makeApp, start };
