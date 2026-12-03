// Issue and validate form tokens and protect public submission routes against abuse.
const crypto = require("node:crypto");
const secret = process.env.FORM_SECRET ||
    (process.env.NODE_ENV === "production"
        ? null
        : crypto.randomBytes(32).toString("hex"));
if (!secret)
    throw Error("Set FORM_SECRET to a shared random secret in production.");
const sign = (data) => crypto.createHmac("sha256", secret).update(data).digest("hex");
const safeEqual = (a, b) => typeof a === "string" &&
    a.length === b.length &&
    crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
const cookie = (req) => ((req.headers.cookie || "").match(/(?:^|;\s*)srca_form=([a-f0-9]{48})(?:;|$)/) || [])[1];
function issue(req, res) {
    const nonce = cookie(req) || crypto.randomBytes(24).toString("hex");
    res.cookie("srca_form", nonce, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 7200000,
    });
    const id = crypto.randomUUID(), time = Date.now(), data = [nonce, req.path, id, time].join("|");
    res.set("Cache-Control", "no-store");
    return [id, time, sign(data)].join(".");
}
const hits = new Map();
// Check the submitted form token before accepting the request.
function protect(req, res, next) {
    const key = req.ip, now = Date.now();
    for (const [k, x] of hits)
        if (x.end <= now)
            hits.delete(k);
    const hit = hits.get(key) || { end: now + 600000, count: 0 };
    hit.count++;
    hits.set(key, hit);
    if (hit.count > 15) {
        res.set("Retry-After", "600");
        return res
            .status(429)
            .render("message", {
                title: "Please try again later",
                message: "Too many forms were sent recently. Please wait ten minutes.",
            });
    }
    const [id, time, sig] = String(req.body.formKey || "").split(".");
    const nonce = cookie(req);
    if (req.body.website ||
        !nonce ||
        !/^[a-f0-9-]{36}$/.test(id) ||
        !/^\d{13}$/.test(time) ||
        now - Number(time) > 7200000 ||
        Number(time) > now ||
        !/^[a-f0-9]{64}$/.test(sig || "") ||
        !safeEqual(sig, sign([nonce, req.path, id, time].join("|")))) {
        return res
            .status(403)
            .render("message", {
                title: "Open a fresh form",
                message: "Please return to the form and try again. Your form may have expired.",
            });
    }
    req.submissionId = id;
    next();
}
module.exports = { issue, protect };
