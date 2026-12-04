// Validate legacy media using the same restricted path and bucket as public media.
const path = require('node:path');
const fs = require('node:fs/promises');
const missing = () => Object.assign(new Error('Photo unavailable.'), { status: 404 });
module.exports = async function check(key, includeBytes = false) {
    if (typeof key !== 'string' || !/^[\w ./-]+\.(webp|png|jpe?g)$/i.test(key) ||
        key.split('/').some(p => p === '.' || p === '..' || !p)) throw missing();
    const type = ({ '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' })[path.extname(key).toLowerCase()];
    if (!process.env.CONTENT_BUCKET) {
        const root = path.resolve(process.env.CONTENT_ROOT || path.join(__dirname, '..', 'storage'));
        const file = await fs.stat(path.join(root, 'media', key));
        if (!file.isFile() || !file.size) throw missing();
        if (includeBytes) return { type, bytes: await fs.readFile(path.join(root, 'media', key)) };
        return;
    }
    const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
    const client = new S3Client({});
    try {
        const object = await client.send(new GetObjectCommand({ Bucket: process.env.CONTENT_BUCKET, Key: 'media/' + key }));
        if (!object.ContentLength || object.ContentLength > 10 * 1024 * 1024) {
            object.Body?.destroy?.();
            throw missing();
        }
        if (includeBytes) return { type, bytes: Buffer.from(await object.Body.transformToByteArray()) };
        object.Body?.destroy?.();
    } finally { client.destroy(); }
};
