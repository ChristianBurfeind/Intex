// Prepare demonstration content for local development; do not use as a production migration.
// All examples live in an explicitly labelled local database. This command
// cannot write sample entries into RDS or into the normal local site.
const path = require("node:path");
if (process.env.DB_HOST ||
    process.env.DATABASE_URL ||
    process.env.NODE_ENV === "production")
    throw Error("Use npm run demo only in local development.");
process.env.SRCA_DEMO = "1";
process.env.LOCAL_DB = path.join(__dirname, "../data/class-demo.sqlite");
const db = require("../lib/db");
async function main() {
    await db.initialize();
    await db.transaction(async (tx) => {
        const insert = async (table, values) => tx.run("INSERT INTO " +
            table +
            " VALUES (" +
            values.map(() => "?").join(",") +
            ") ON CONFLICT DO NOTHING", values);
        const day = "2026-11-20", date = day + "T10:00:00.000Z";
        await insert("staff_roles", ["editor", "Reviews field records"]);
        await insert("staff_accounts", [
            "demo-editor",
            "demo-identity",
            "editor@example.invalid",
            "Demo",
            "Editor",
            "editor",
            "inactive",
            false,
            false,
            null,
        ]);
        const examples = [
            [
                "demo-school",
                "education",
                "School materials visit",
                "A sample school supply visit on Guadalcanal.",
                "Guadalcanal",
                -9.43,
                159.95,
                18,
            ],
            [
                "demo-water",
                "basic-needs",
                "Water tank visit",
                "A sample field visit to record water access.",
                "Malaita",
                -8.77,
                160.7,
                12,
            ],
            [
                "demo-workshop",
                "job-creation",
                "Community workshop",
                "A sample workshop where employees learn repair skills.",
                "Western Province",
                -8.1,
                156.84,
                null,
            ],
        ];
        for (const [id, pillar, title, desc, location, lat, lon, people,] of examples) {
            const idx = examples.findIndex((row) => row[0] === id) + 1;
            await insert("work_items", [
                id,
                pillar,
                title,
                desc,
                "active",
                "2026-06-01",
                location,
            ]);
            await insert("public_locations", [id, lat, lon, "demo-editor", date]);
            await insert("field_entries", [
                id,
                "d792f974-2064-4919-a275-00000000000" + idx,
                null,
                id,
                "demo-editor",
                people == null ? "business metrics" : "people served",
                day,
                lat,
                lon,
                null,
                date,
                date,
            ]);
            await insert("entry_reviews", [
                id,
                1,
                "approved",
                "demo-editor",
                date,
                null,
            ]);
            if (people != null)
                await insert("people_counts", [id, people]);
            else {
                await insert("businesses", [
                    id,
                    "Sample update: workshop income covers materials. Training is still donor-supported.",
                ]);
                await insert("business_measurements", [
                    id,
                    "2026-11-01",
                    4,
                    80,
                    2400,
                    "SBD",
                ]);
            }
        }
        await insert("media_assets", [
            "demo-story",
            "demo-school",
            "story",
            null,
            "A sample field team delivered learning materials and recorded the number of students reached.",
            "School materials visit",
            null,
            "published",
        ]);
        await insert("asset_consents", [
            "demo-story",
            1,
            "Example participant",
            "Example guardian",
            "guardian",
            date,
            null,
        ]);
        await insert("opportunities", [
            "demo-water-study",
            "basic-needs",
            "Plan a water tank maintenance guide",
            "Develop a short illustrated guide that local teams can use to check and care for water tanks.",
            "Open to university student teams.",
            "2099-12-01T23:59:00.000Z",
            "open",
            1000,
            "USD",
            null,
        ]);
        await insert("opportunity_deliverables", [
            "demo-water-study",
            1,
            "An illustrated maintenance checklist.",
        ]);
        await insert("rubric_criteria", [
            "demo-water-study",
            "fit",
            "Usefulness for local teams",
            5,
        ]);
    });
    await require("../index").start();
}
main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
});
