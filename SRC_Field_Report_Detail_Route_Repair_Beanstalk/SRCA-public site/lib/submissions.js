// Validate and persist public forms. Each inquiry stores its own submitted identity while preserving
// shared contact records.
const crypto = require("node:crypto");
const db = require("./db");
const { openWhere, timeNow } = require("./public-data");
const countries = require("./countries.json");
const trim = (v, max = 200) => typeof v === "string" ? v.trim().slice(0, max) : "";
const list = (v) => [
    ...new Set(Array.isArray(v) ? v : typeof v === "string" ? [v] : []),
];
const emailOK = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const ranges = [
    "Under $1,000",
    "$1,000–$4,999",
    "$5,000–$24,999",
    "$25,000 or more",
    "Prefer to discuss",
];
function person(body) {
    return {
        first: trim(body.first, 100),
        last: trim(body.last, 100),
        email: trim(body.email, 254).toLowerCase(),
        country: trim(body.country),
        state: trim(body.state, 120),
        phone: trim(body.phone, 45),
    };
}
function personErrors(p) {
    const errors = [];
    if (!p.first || !p.last)
        errors.push("Enter your first and last name.");
    if (!emailOK(p.email))
        errors.push("Enter a valid email address.");
    if (!countries.includes(p.country))
        errors.push("Choose your country.");
    return errors;
}
// Maintain a shared contact record keyed by email without overwriting per-inquiry submitted details.
async function savePerson(tx, p) {
    // A public submission cannot overwrite an existing contact’s identity or address.
    await tx.run("INSERT INTO contacts(email,first_name,last_name,phone,country,state_or_province) VALUES (?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING", [p.email,
    p.first,
    p.last,
    p.phone || null,
    p.country,
    p.state || null]);
}
// Validate and normalize the inquiry form before it reaches the database.
function parseInquiry(b, options) {
    const p = person(b), errors = personErrors(p);
    const v = {
        ...p,
        type: trim(b.type),
        org: trim(b.org),
        role: trim(b.role),
        range: trim(b.range),
        university: trim(b.university),
        program: trim(b.program),
        message: trim(b.message, 4000),
        pillars: list(b.pillars),
        support: list(b.support),
        consent: true,
        news: b.news === "yes",
        source: trim(b.source),
    };
    if (!options.types.some((t) => t.inquiry_type_code === v.type))
        errors.push("Choose an inquiry type.");
    if ((["funder", "university", "business"].includes(v.type) ||
        v.org ||
        v.role) &&
        (!v.org || !v.role))
        errors.push("Enter the organization and your role.");
    if (v.type === "university" && (!v.program || !v.university))
        errors.push("Enter the university and program.");
    if (["donor", "funder"].includes(v.type) && !ranges.includes(v.range))
        errors.push('Choose a giving range or "Prefer to discuss".');
    if (!v.pillars.length ||
        !v.pillars.every((x) => options.pillars.some((p) => p.pillar_code === x)))
        errors.push("Choose at least one area of interest.");
    if (!v.support.length ||
        !v.support.every((x) => options.support.some((s) => s.support_type_code === x)))
        errors.push("Choose at least one type of support.");
    if (!v.message)
        errors.push("Write a short message.");
    return { v, errors };
}
// Save the inquiry and its submitted snapshot together using the existing transaction boundary.
async function saveInquiry(v, ref) {
    return db.transaction(async (tx) => {
        if (!(await db.claimSubmission(tx, ref)))
            return false;
        await savePerson(tx, v);
        const org = v.org
            ? "org-" +
            crypto
                .createHash("sha256")
                .update(v.org.toLowerCase())
                .digest("hex")
                .slice(0, 32)
            : null;
        if (org) {
            await tx.run("INSERT INTO organizations VALUES (?,?) ON CONFLICT DO NOTHING", [org, v.org]);
            await tx.run("INSERT INTO organization_contacts VALUES (?,?,?) ON CONFLICT DO NOTHING", [org,
                v.email,
                v.role]);
        }
        const now = timeNow();
        await tx.run(`INSERT INTO inquiries(inquiry_ref,email,inquiry_type_code,organization_key,giving_range,university,program,message,newsletter_opt_in,consent_to_contact,source_page,submitted_at,submitted_details)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
            ref,
            v.email,
            v.type,
            org,
            ["donor", "funder"].includes(v.type) ? v.range : null,
            v.type === "university" ? v.university : null,
            v.type === "university" ? v.program : null,
            v.message,
            v.news,
            true,
            v.source,
            now,
            // Preserve this inquiry’s submitted identity, including explicit blanks.
            JSON.stringify(v),
        ]);
        for (const pillar of v.pillars)
            await tx.run("INSERT INTO inquiry_pillars VALUES (?,?)", [ref, pillar]);
        for (const support of v.support)
            await tx.run("INSERT INTO inquiry_support_types VALUES (?,?)", [
                ref,
                support,
            ]);
        await tx.run("INSERT INTO inquiry_status_events VALUES (?,1,?,NULL,?)", [
            ref,
            "new",
            now,
        ]);
        await tx.run("INSERT INTO inquiry_messages(inquiry_ref,message_no,message_type,body,delivery_state) VALUES (?,1,?,?,?)", [
            ref,
            "acknowledgement",
            "Thank you for contacting Solomon Rise & Care Association. We have received your inquiry.",
            "queued",
        ]);
        return true;
    });
}
// Normalize and validate a university opportunity application.
function parseApplication(b) {
    const v = {
        ...person(b),
        team: trim(b.team),
        university: trim(b.university),
        program: trim(b.program),
        proposal: trim(b.proposal, 6000),
        consent: b.consent === "yes",
    };
    const errors = personErrors(v);
    if (!v.team || !v.university || !v.proposal)
        errors.push("Enter your team name, university and proposal.");
    if (!v.consent)
        errors.push("Give permission for SR&C to review your application and contact you.");
    return { v, errors };
}
async function saveApplication(v, op, ref) {
    return db.transaction(async (tx) => {
        if ((await tx.all("SELECT application_ref FROM applications WHERE application_ref=?", [ref])).length)
            return true;
        const [open] = await tx.all("SELECT opportunity_ref FROM opportunities WHERE opportunity_ref=? AND " +
            openWhere +
            (db.postgres ? " FOR SHARE" : ""), [op, timeNow()]);
        if (!open)
            return false;
        if (!(await db.claimSubmission(tx, ref)))
            return true;
        await savePerson(tx, v);
        await tx.run(`INSERT INTO applications(application_ref,opportunity_ref,lead_email,team_name,university,program,proposal,contact_consent,submitted_at,status) VALUES (?,?,?,?,?,?,?,?,?,?)`, [
            ref,
            op,
            v.email,
            v.team,
            v.university,
            v.program || null,
            v.proposal,
            true,
            timeNow(),
            "submitted",
        ]);
        return true;
    });
}
module.exports = {
    ranges,
    countries,
    parseInquiry,
    saveInquiry,
    parseApplication,
    saveApplication,
    trim,
};
