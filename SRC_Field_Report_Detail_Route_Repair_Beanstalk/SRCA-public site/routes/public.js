// Render public pages and handle validated inquiry and application submissions.
const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const db = require("../lib/db");
const data = require("../lib/public-data");
const content = require("../lib/content");
const officeContact = require("../lib/office-contact");
const forms = require("../lib/forms");
const submissions = require("../lib/submissions");
const email = require("../lib/email");
const inquiryAi = require("../lib/inquiry-ai");
function queueTriage(ref) {
    if (db.postgres && inquiryAi.enabled()) {
        setImmediate(() => inquiryAi.triage(ref).catch(error => console.error("Inquiry triage failed", error.code || error.status || "unknown")));
    }
}
const router = express.Router();
const websiteMedia = require('../lib/website-media');
router.get(/^\/website-media\/(.+)$/, async (req,res,next)=>{
 try {const key=decodeURIComponent(req.params[0]);
 const [published]=await db.all(`SELECT 1 FROM pages p JOIN page_sections s ON s.slug=p.slug AND s.revision_no=p.published_revision_no WHERE s.section_key='editor-photo' AND s.body=? LIMIT 1`,[key]);
 if(!published) return res.sendStatus(404);
 const photo=await websiteMedia.get(key);
 res.set({'Content-Type':photo.mime,'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'});
 for await(const chunk of photo.body) res.write(chunk);return res.end();
 }catch(err){next(err);}
});
const serveFile = require("../lib/files");
const notFound = (res) => res
    .status(404)
    .render("message", {
        title: "Page not found",
        message: "Choose a page from the menu or return home.",
    });
const safeLink = (value) => {
    try {
        const u = new URL(value);
        return u.protocol === "https:" ? u.href : null;
    }
    catch {
        return null;
    }
};
router.use((req, res, next) => {
    Object.assign(res.locals, {
        pathName: req.path,
        portal: req.app.locals.portal || null,
        fieldApp: req.app.locals.fieldApp || null,
        demo: process.env.SRCA_DEMO === "1",
        cms: { sections: [] },
        icons: content.icons,
        canonicalPillar: content.canonicalPillar,
        safeLink,
        date: (v) => v
            ? new Intl.DateTimeFormat("en-US", {
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: "UTC",
            }).format(new Date(v))
            : "Not reported",
        href: encodeURIComponent,
        number: (v) => (v == null ? "—" : Number(v).toLocaleString("en-US")),
        slot: (key) => {
            const p = content.placements[key];
            return p &&
                fs.existsSync(path.join(__dirname, "../public/photos", p.file))
                ? { url: "/photos/" + p.file, alt: p.alt }
                : null;
        },
    });
    next();
});
// All public HTML pages (including team forms and confirmation pages) use the
// same published contact details. Load them once per request, including for
// error pages returned by the media and document routes.
router.use(async (req, res, next) => {
    res.locals.office = await officeContact.publishedOffice(db);
    if (!/^\/(media|documents)\//.test(req.path))
        res.set("Cache-Control", "no-store");
    next();
});
async function page(res, slug, view, title, props = {}) {
    const cms = await data.publishedPage(slug);
    res.render(view, { ...props, cms, title: cms.title || title });
}
// Assemble the homepage using published content and approved impact data.
router.get("/", async (req, res) => {
    const [items, { pillars }, [profile]] = await Promise.all([
        data.mapWorkList(),
        data.lists(),
        db.all("SELECT * FROM organization_profile WHERE profile_key='srca'"),
    ]);
    await page(res, "home", "home", "Home", {
        items,
        pillars,
        profile: content.withProfileDefaults(profile),
        totals: data.totals(items),
    });
});
router.get("/about", async (req, res) => {
    const [[profile], leaders, partners] = await Promise.all([
        db.all("SELECT * FROM organization_profile WHERE profile_key='srca'"),
        db.all("SELECT * FROM leadership_profiles ORDER BY display_order"),
        db.all("SELECT o.name,p.public_summary,p.website_url FROM public_partners p JOIN organizations o ON p.organization_key=o.organization_key ORDER BY display_order"),
    ]);
    await page(res, "about", "about", "About", {
        profile: content.withProfileDefaults(profile),
        leaders,
        partners: partners.length ? partners : content.partners
    });
});
router.get("/our-work", async (req, res) => page(res, "our-work", "work", "Our work", {
    ...(await data.lists()),
    programs: content.programs,
}));
router.get("/our-work/:pillar", async (req, res) => {
    const allPillars = (await data.lists()).pillars;
    const pillar = allPillars.find(p => p.pillar_code === req.params.pillar) ||
        allPillars.find(p => content.canonicalPillar(p.pillar_code) === content.canonicalPillar(req.params.pillar));
    if (!pillar)
        return notFound(res);
    const items = (await data.workList()).filter((w) => w.pillar_code === pillar.pillar_code);
    const media = (await data.assets()).filter((a) => items.some((w) => w.work_ref === a.work_ref));
    await page(res, "our-work/" + pillar.pillar_code, "pillar", pillar.name, {
        pillar,
        items,
        media,
        programs: content.programs[pillar.pillar_code] || [],
        totals: data.totals(items),
    });
});
// Build the current and historical map views with approved location/category data.
router.get("/impact-map", async (req, res) => {
    const lastYear = new Date().getUTCFullYear() - 1;
    const requestedYear = Number(req.query.year);
    const year = Number.isInteger(requestedYear) && requestedYear >= 1900 && requestedYear <= lastYear
        ? requestedYear
        : lastYear;
    const before = `${year + 1}-01-01`;
    const snapshot = req.query.view === "then" ? "then" : "now";
    const [current, historical, assets] = await Promise.all([
        data.mapWorkList(),
        data.mapWorkList(before),
        data.assets(null, snapshot === "then" ? before : undefined),
    ]);
    const mapped = (works) => works.filter((w) => w.lat != null && w.lon != null
        && Number.isFinite(Number(w.lat)) && Number.isFinite(Number(w.lon)));
    const now = mapped(current);
    const then = mapped(historical);
    const items = snapshot === "then" ? then : now;
    const refs = new Set(items.map((w) => w.work_ref));
    const media = assets.filter((asset) => refs.has(asset.work_ref));
    await page(res, "impact-map", "map", "Impact map", {
        items, media, snapshot, year, lastYear,
        now: { locations: now.length, ...data.totals(now) },
        then: { locations: then.length, ...data.totals(then) },
    });
});
router.get("/businesses", async (req, res) => page(res, "businesses", "businesses", "Our businesses", {
    items: (await data.workList()).filter((w) => w.business_ref),
}));
router.get(["/businesses/:ref", "/projects/:ref"], async (req, res) => {
    const item = (await data.workList()).find((w) => w.work_ref === req.params.ref &&
        Boolean(w.business_ref) === req.path.startsWith("/businesses/"));
    if (!item)
        return notFound(res);
    res.set("Cache-Control", "no-store");
    await page(res, req.path.slice(1), "project", item.name, {
        item,
        media: await data.assets(item.work_ref),
        totals: data.totals([item]),
    });
});
router.get("/accountability", async (req, res) => page(res, "accountability", "accountability", "Accountability", {
    docs: await db.all("SELECT * FROM documents WHERE published_at IS NOT NULL AND published_at<=? ORDER BY published_at DESC", [data.timeNow()]),
}));
// Verify a document is published before delegating to the controlled file handler.
router.get("/documents/:ref", async (req, res) => {
    const [doc] = await db.all("SELECT file_key FROM documents WHERE document_key=? AND published_at IS NOT NULL AND published_at<=?", [req.params.ref,
    data.timeNow()]);
    if (!doc)
        return notFound(res);
    return serveFile(res, "documents", doc.file_key, /^[\w ./-]+\.pdf$/i, notFound);
});
const { photoKey, readPhoto } = require("../../SRCA_Field_App/report-revisions");

// Check current publication eligibility before retrieving media.
router.get("/media/:ref", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const photo = await data.photo(req.params.ref);
    if (!photo)
        return notFound(res);
    if (photoKey(photo.storage_key, photo.client_submission_uuid)) {
        try {
            const bytes = await readPhoto(photo.storage_key, photo.client_submission_uuid);
            return res.set("Cache-Control", "private, no-store").type("jpeg").send(bytes);
        } catch (error) {
            if (error.status === 404 || error.name === "NoSuchKey" || error.code === "ENOENT" || error.$metadata?.httpStatusCode === 404)
                return notFound(res);
            throw error;
        }
    }
    return serveFile(res, "media", photo.storage_key, /^[\w ./-]+\.(webp|png|jpe?g)$/i, notFound);
});
router.get("/get-involved", async (req, res) => page(res, "get-involved", "involved", "Get involved", {
    paths: await (async () => {
        const rows = await db.all("SELECT * FROM support_paths ORDER BY CASE path_key WHEN 'donors' THEN 1 WHEN 'universities' THEN 2 ELSE 3 END");
        if (rows.length)
            return rows;
        const { types } = await data.lists();
        return content.supportPaths.filter(p => types.some(t => t.inquiry_type_code === p.inquiry_type_code));
    })(),
}));
const allowedSources = [
    "/contact",
    "/get-involved",
    "/get-involved/donors",
    "/get-involved/universities",
    "/get-involved/businesses",
    "/university-projects",
    "/businesses",
    "/accountability",
    "/about",
];
async function contact(req, res, v = {}, errors = []) {
    const contacts = await db.all("SELECT s.first_name,s.last_name,c.public_role,c.public_email FROM public_contacts c JOIN staff_accounts s ON s.staff_ref=c.staff_ref ORDER BY c.display_order");
    await page(res, "contact", "contact", "Contact", {
        ...(await data.lists()),
        contacts,
        v,
        errors,
        formKey: forms.issue(req, res),
        countries: submissions.countries,
        ranges: submissions.ranges,
    });
}
router.get("/contact", (req, res) => contact(req, res, {
    type: typeof req.query.type === "string" ? req.query.type : "",
    source: allowedSources.includes(req.query.from)
        ? req.query.from
        : "/contact",
}));
// Validate the contact form and save the submission before queuing email or AI processing.
router.post("/contact", forms.protect, async (req, res) => {
    const { v, errors } = submissions.parseInquiry(req.body, await data.lists());
    if (!allowedSources.includes(v.source))
        v.source = "/contact";
    if (errors.length) {
        res.status(422);
        return contact(req, res, v, errors);
    }
    const created = await submissions.saveInquiry(v, req.submissionId);
    res.redirect(303, "/thank-you/inquiry");
    if (created)
        queueTriage(req.submissionId);
    if (created)
        setImmediate(() => email.notifyInquiry(req.submissionId, v).catch(error => console.error('Inquiry email processing failed', error.message)));
});
async function inquiry(req, res, v = {}, errors = []) {
    await page(res, "inquiry", "inquiry", "Send an Inquiry", {
        ...(await data.lists()),
        v, errors,
        formKey: forms.issue(req, res),
        countries: submissions.countries,
        ranges: submissions.ranges,
    });
}
router.get("/inquiry", (req, res) => inquiry(req, res, {
    type: typeof req.query.type === "string" ? req.query.type : "",
    source: allowedSources.includes(req.query.from) ? req.query.from : "/contact",
}));
// Apply form-token protection and save the submitted identity snapshot.
router.post("/inquiry", forms.protect, async (req, res) => {
    const { v, errors } = submissions.parseInquiry(req.body, await data.lists());
    if (!allowedSources.includes(v.source))
        v.source = "/contact";
    if (errors.length) {
        res.status(422);
        return inquiry(req, res, v, errors);
    }
    const created = await submissions.saveInquiry(v, req.submissionId);
    res.redirect(303, "/thank-you/inquiry");
    if (created)
        queueTriage(req.submissionId);
    if (created)
        setImmediate(() => email.notifyInquiry(req.submissionId, v).catch(error => console.error('Inquiry email processing failed', error.message)));
});
router.get("/university-projects", async (req, res) => page(res, "university-projects", "opportunities", "University project board", {
    items: await db.all("SELECT o.*,p.name AS pillar_name FROM opportunities o JOIN pillars p ON o.pillar_code=p.pillar_code WHERE lower(o.status)='open' AND o.deadline>? ORDER BY o.deadline", [data.timeNow()]),
}));
async function application(req, res, v = {}, errors = []) {
    const ref = req.params.ref;
    const [op] = await db.all("SELECT * FROM opportunities WHERE opportunity_ref=? AND " + data.openWhere, [ref,
        data.timeNow()]);
    if (!op)
        return res
            .status(404)
            .render("message", {
                title: "This opportunity is closed",
                message: "Visit the university project board to find current openings.",
            });
    const [deliverables, rubric] = await Promise.all([
        db.all("SELECT description FROM opportunity_deliverables WHERE opportunity_ref=? ORDER BY deliverable_no", [ref]),
        db.all("SELECT label,max_score FROM rubric_criteria WHERE opportunity_ref=? ORDER BY criterion_code", [ref]),
    ]);
    await page(res, "university-projects/" + ref, "apply", op.title, {
        op,
        deliverables,
        rubric,
        v,
        errors,
        formKey: forms.issue(req, res),
        countries: submissions.countries,
    });
}
router.get("/university-projects/:ref", (req, res) => application(req, res));
// Validate and store an application for the selected university opportunity.
router.post("/university-projects/:ref", forms.protect, async (req, res) => {
    const { v, errors } = submissions.parseApplication(req.body);
    if (errors.length) {
        res.status(422);
        return application(req, res, v, errors);
    }
    if (!(await submissions.saveApplication(v, req.params.ref, req.submissionId)))
        return res
            .status(409)
            .render("message", {
                title: "Applications have closed",
                message: "Please check the project board for another opportunity.",
            });
    res.redirect(303, "/thank-you/application");
});
router.get("/thank-you/:kind", (req, res) => {
    const messages = {
        inquiry: [
            "Inquiry received",
            "Thank you for getting in touch. Your message is with the SR&C team.",
        ],
        application: [
            "Application received",
            "Thank you. Your proposal is ready for the review team.",
        ],
        report: [
            "Report received",
            "Your milestone report is ready for staff review.",
        ],
    };
    const entry = Object.hasOwn(messages, req.params.kind)
        ? messages[req.params.kind]
        : null;
    if (!entry)
        return notFound(res);
    res.render("message", { title: entry[0], message: entry[1] });
});
router.get("/privacy", (req, res) => page(res, "privacy", "privacy", "Privacy"));
module.exports = { router, notFound };
