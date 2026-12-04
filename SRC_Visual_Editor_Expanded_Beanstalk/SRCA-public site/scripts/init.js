// Initialize the configured development data store.
const db = require("../lib/db");
db.initialize()
    .then(() => console.log("SRCA public tables and organization content are ready."))
    .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
    })
    .finally(() => db.close());
