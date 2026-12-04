// Send inquiry notifications and confirmations using the configured SMTP credentials and TLS transport.
"use strict";
// SMTP over implicit TLS (port 465). No third-party package or provider lock-in.
// Gmail App Passwords work for demos; production credentials belong in Secrets Manager.
const tls = require('node:tls');
const db = require('./db');
const CRLF = '\r\n';
const safeAddress = value => /^[^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+$/.test(value || '');
const headerSafe = value => String(value || '').replace(/[\r\n]/g, ' ').slice(0, 180);
const enabled = () => Boolean(process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASSWORD &&
    process.env.EMAIL_FROM);
// Open the existing implicit TLS SMTP connection and validate envelope/header addresses.
function smtpSend({ to, subject, text, replyTo }) {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 465);
    const from = process.env.EMAIL_FROM;
    if (!enabled())
        throw Error('Email is not configured');
    if (!safeAddress(to) || !safeAddress(from) || !safeAddress(process.env.SMTP_USER))
        throw Error('Invalid SMTP email address');
    if (replyTo && !safeAddress(replyTo))
        throw Error('Invalid reply-to address');
    if (port !== 465)
        throw Error('This SMTP transport requires implicit TLS on port 465');
    return new Promise((resolve, reject) => {
        const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: true });
        socket.setTimeout(15000);
        let buffer = '', pending = [], multiline = [], closed = false;
        function fail(error) {
            if (closed)
                return;
            closed = true;
            socket.destroy();
            reject(error);
        }
        socket.on('timeout', () => fail(Error('SMTP timed out')));
        socket.on('error', fail);
        socket.on('close', () => {
            if (!closed)
                fail(Error('SMTP connection closed'));
        });
        socket.on('data', chunk => {
            buffer += chunk.toString('utf8');
            while (buffer.includes(CRLF)) {
                const idx = buffer.indexOf(CRLF), line = buffer.slice(0, idx);
                buffer = buffer.slice(idx + 2);
                if (!/^\d{3}[ -]/.test(line))
                    continue;
                multiline.push(line);
                if (line[3] === ' ') {
                    const entry = pending.shift();
                    const result = { code: Number(line.slice(0, 3)), lines: multiline.join('\n') };
                    multiline = [];
                    if (entry)
                        entry(result);
                }
            }
        });
        function response() {
            return new Promise((ok, bad) => {
                pending.push(r => r.code >= 400 ? bad(Error('SMTP ' + r.code + ': ' + r.lines.slice(0, 300))) : ok(r));
            });
        }
        function command(value) {
            const waiting = response();
            socket.write(value + CRLF);
            return waiting;
        }
        const address = x => '<' + x + '>';
        (async () => {
            await response();
            await command('EHLO srca.local');
            await command('AUTH LOGIN');
            await command(Buffer.from(process.env.SMTP_USER).toString('base64'));
            await command(Buffer.from(process.env.SMTP_PASSWORD).toString('base64'));
            await command('MAIL FROM:' + address(from));
            await command('RCPT TO:' + address(to));
            await command('DATA');
            const headers = ['From: ' + address(from),
            'To: ' + address(to),
            'Subject: ' + headerSafe(subject),
            'Date: ' + new Date().toUTCString(),
                'MIME-Version: 1.0',
                'Content-Type: text/plain; charset=UTF-8',
                'Content-Transfer-Encoding: 8bit'];
            if (replyTo)
                headers.push('Reply-To: ' + address(replyTo));
            const message = headers.join(CRLF) + CRLF + CRLF + String(text).replace(/\r?\n/g, CRLF).replace(/(^|\r\n)\./g, '$1..');
            const result = await command(message + CRLF + '.');
            // SMTP accepted the message; do not mark failed if QUIT itself fails.
            closed = true;
            socket.end('QUIT' + CRLF);
            resolve(result);
        })().catch(fail);
    });
}
async function sendOne(ref, number, to, subject, body, replyTo) {
    // Claim once so repeated HTTP submissions cannot send duplicates.
    const claimed = await db.all("UPDATE inquiry_messages SET delivery_state='sending' WHERE inquiry_ref=? AND message_no=? AND delivery_state='queued' RETURNING inquiry_ref", [ref,
        number]);
    if (!claimed.length)
        return;
    try {
        await smtpSend({ to, subject, text: body, replyTo });
        await db.run("UPDATE inquiry_messages SET delivery_state='sent',sent_at=? WHERE inquiry_ref=? AND message_no=?", [new Date().toISOString(),
            ref,
            number]);
    }
    catch (error) {
        console.error('Inquiry email delivery failed', { ref, number, message: error.message });
        await db.run("UPDATE inquiry_messages SET delivery_state='failed' WHERE inquiry_ref=? AND message_no=?", [ref,
            number]);
    }
}
// Build the acknowledgement using this submission’s name and email, not the shared contact record.
async function notifyInquiry(ref, v) {
    if (!enabled()) {
        console.warn('SMTP not configured; inquiry saved without email delivery', ref);
        return;
    }
    const first = String(v.first || '').replace(/[\r\n]/g, ' ').slice(0, 100);
    const acknowledgement = `Hello ${first},\n\nThank you for reaching out to Solomon Rise & Care Association. We appreciate your interest in supporting families and communities in the Solomon Islands.\n\nWe have received your inquiry, and a member of our team will review it and follow up with you.\n\nThank you again for taking the time to connect with us.\n\nWarm regards,\nSolomon Rise & Care Association`;
    await sendOne(ref, 1, v.email, 'We received your inquiry - Solomon Rise & Care Association', acknowledgement, process.env.EMAIL_REPLY_TO || process.env.EMAIL_FROM);
    const staff = process.env.EMAIL_NOTIFICATION_TO;
    if (staff && safeAddress(staff)) {
        const body = `A new inquiry has been received.\n\nName: ${v.first} ${v.last}\nType: ${v.type}\nReference: ${ref}\n\nSign in to the SRCA admin portal to review and respond. Do not reply directly to this automated notification.`;
        await db.run("INSERT INTO inquiry_messages(inquiry_ref,message_no,message_type,body,delivery_state) VALUES (?,2,'staff_notification',?,'queued') ON CONFLICT DO NOTHING", [ref,
            body]);
        await sendOne(ref, 2, staff, 'New SRCA inquiry received', body);
    }
}
module.exports = { notifyInquiry, enabled, smtpSend };
