// Exercise the configured email integration explicitly; do not run against real recipients without
// authorization.
'use strict';
// Run: node --env-file=.env test-email.js your-address@example.com
const { smtpSend } = require('./SRCA-public site/lib/email');
const recipient = process.argv[2];
if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    console.error('Usage: node --env-file=.env test-email.js recipient@example.com');
    process.exit(2);
}
smtpSend({
    to: recipient,
    subject: 'SR&C inquiry email delivery test',
    text: 'This is a test email from the SR&C inquiry notification system. No inquiry was submitted.',
    replyTo: process.env.EMAIL_REPLY_TO || process.env.EMAIL_FROM
}).then(() => {
    console.log('Gmail SMTP accepted the test message. Check the recipient inbox and spam folder.');
}).catch(err => {
    console.error('Email test failed:', err.message);
    process.exitCode = 1;
});
