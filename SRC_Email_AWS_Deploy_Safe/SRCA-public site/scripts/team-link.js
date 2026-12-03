// Generate a time-limited private reporting link for an awarded team.
// Run from the server terminal; give the resulting private link only to the team lead.
const db = require("../lib/db");
const crypto = require("node:crypto");
async function main() {
    const ref = process.argv[2], base = new URL(process.env.PUBLIC_ORIGIN || "http://localhost:3000");
    if (!ref)
        throw Error("Provide an awarded application reference.");
    if (process.env.NODE_ENV === "production" && base.protocol !== "https:")
        throw Error("Set PUBLIC_ORIGIN to your HTTPS hostname.");
    const token = crypto.randomBytes(32).toString("hex");
    await db.transaction(async (tx) => {
        if (!(await tx.all("SELECT application_ref FROM awards WHERE application_ref=?", [ref])).length)
            throw Error("Award not found.");
        await tx.run("DELETE FROM team_report_access WHERE application_ref=?", [
            ref,
        ]);
        await tx.run("INSERT INTO team_report_access VALUES (?,?,?)", [
            crypto.createHash("sha256").update(token).digest("hex"),
            ref,
            new Date(Date.now() + 90 * 86400000).toISOString(),
        ]);
    });
    console.log(new URL("/team-reports/" + token, base).href);
}
main()
    .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
    })
    .finally(() => db.close());
