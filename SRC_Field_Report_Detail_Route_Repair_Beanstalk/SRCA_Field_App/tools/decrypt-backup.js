// Recover an encrypted offline-report backup locally using its password. Treat the decrypted output as
// private.
// Run only on a trusted administrator computer. Output contains private data.
const fs = require('fs'), crypto = require('crypto');
const [, , input, output] = process.argv;
if (!input || !output || !process.env.BACKUP_PASSWORD)
    throw Error('Set BACKUP_PASSWORD and provide input and output paths');
const b = fs.readFileSync(input);
if (b.subarray(0, 5).toString() !== 'SRCA1' || b.length < 49)
    throw Error('Invalid backup');
const key = crypto.pbkdf2Sync(process.env.BACKUP_PASSWORD, b.subarray(5, 21), 600000, 32, 'sha256');
const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(21, 33));
d.setAuthTag(b.subarray(-16));
const plain = Buffer.concat([d.update(b.subarray(33, -16)), d.final()]);
JSON.parse(plain);
fs.writeFileSync(output, plain, { flag: 'wx', mode: 0o600 });
