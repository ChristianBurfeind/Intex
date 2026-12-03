// Serve stored documents through controlled paths rather than exposing arbitrary filesystem locations.
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const types = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".pdf": "application/pdf",
};
let s3;
async function serveFile(res, folder, key, allowed, notFound) {
    // The calling route performs its publication/consent check on every request.
    if (typeof key !== "string" ||
        key.includes("\\") ||
        !allowed.test(key) ||
        key.split("/").some((p) => p === ".." || p === "." || !p))
        return notFound(res);
    res.set("Cache-Control", "private, no-store");
    if (!process.env.CONTENT_BUCKET) {
        const store = path.resolve(process.env.CONTENT_ROOT || path.join(__dirname, "..", "storage"));
        return res.sendFile(key, { root: path.join(store, folder), cacheControl: false, dotfiles: "deny" }, (err) => {
            if (err && !res.headersSent)
                notFound(res);
        });
    }
    const { S3Client, GetObjectCommand } = require("@aws-sdk/client-s3");
    s3 ||= new S3Client({});
    try {
        const file = await s3.send(new GetObjectCommand({
            Bucket: process.env.CONTENT_BUCKET,
            Key: folder + "/" + key,
        }));
        res.type(types[path.extname(key).toLowerCase()]);
        await pipeline(file.Body, res);
    }
    catch (error) {
        if (!res.headersSent &&
            (error.name === "NoSuchKey" || error.$metadata?.httpStatusCode === 404))
            return notFound(res);
        throw error;
    }
}
module.exports = serveFile;
