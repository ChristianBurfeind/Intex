// Serve private awarded-team progress reports using time-limited access tokens.
const router = require("express").Router();
const crypto = require("node:crypto");
const db = require("../lib/db");
const { issue, protect } = require("../lib/forms");
const now = () => new Date().toISOString();
async function award(req, res, next) {
    res.set({
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
    });
    const hash = crypto
        .createHash("sha256")
        .update(req.params.token)
        .digest("hex");
    const [team] = await db.all(`SELECT a.application_ref,a.team_name,w.amount,w.currency
    FROM team_report_access t JOIN awards w ON t.application_ref=w.application_ref
    JOIN applications a ON w.application_ref=a.application_ref WHERE t.token_hash=? AND t.expires_at>?`, [hash, now()]);
    if (!team)
        return res
            .status(404)
            .render("message", {
                title: "Team link unavailable",
                message: "Ask your SR&C contact for a current team link.",
            });
    req.team = team;
    next();
}
async function show(req, res, error = "") {
    const ref = req.team.application_ref;
    const rows = await db.all(`SELECT m.*,
    (SELECT sum(d.amount) FROM disbursements d WHERE d.application_ref=m.application_ref AND d.milestone_no=m.milestone_no) AS released
    FROM milestones m WHERE application_ref=? ORDER BY milestone_no`, [ref]);
    const reports = await db.all("SELECT milestone_no,submitted_at,summary,review_status FROM progress_reports WHERE application_ref=? ORDER BY submitted_at DESC", [ref]);
    res.render("reports", {
        title: "Team progress",
        team: req.team,
        rows,
        reports,
        error,
        formKey: issue(req, res),
    });
}
router.get("/:token", award, (req, res) => show(req, res));
router.post("/:token", award, protect, async (req, res) => {
    const n = Number(req.body.milestone), summary = typeof req.body.summary === "string" ? req.body.summary.trim() : "";
    if (!Number.isInteger(n) ||
        !summary ||
        summary.length > 6000 ||
        req.body.consent !== "yes") {
        res.status(422);
        return show(req, res, "Choose a milestone, enter a report (up to 6,000 characters) and confirm permission to share it.");
    }
    const ok = await db.transaction(async (tx) => {
        const ref = req.team.application_ref;
        const [milestone] = await tx.all("SELECT milestone_no FROM milestones WHERE application_ref=? AND milestone_no=?" +
            (db.postgres ? " FOR UPDATE" : ""), [ref, n]);
        if (!milestone)
            return false;
        if (!(await db.claimSubmission(tx, req.submissionId)))
            return true;
        const [last] = await tx.all("SELECT MAX(report_no) AS n FROM progress_reports WHERE application_ref=? AND milestone_no=?", [ref,
            n]);
        await tx.run("INSERT INTO progress_reports(application_ref,milestone_no,report_no,submitted_at,summary,review_status) VALUES(?,?,?,?,?,?)", [ref,
            n,
            Number(last.n || 0) + 1,
            now(),
            summary,
            "pending"]);
        return true;
    });
    if (!ok) {
        res.status(422);
        return show(req, res, "Choose a milestone assigned to your team.");
    }
    res.redirect(303, "/thank-you/report");
});
module.exports = router;
