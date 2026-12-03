# SRCA email notifications - setup and handoff

## What is implemented
When a valid public inquiry is saved, the application attempts (1) a friendly, personalized acknowledgment to the submitter and (2) a staff notification to `EMAIL_NOTIFICATION_TO`. The public response does not depend on SMTP availability. The existing `inquiry_messages` table records `queued`, `sending`, `sent`, or `failed` delivery states. A repeated submission ID does not generate a second set of emails. The acknowledgment is a fixed template, not an AI-generated reply.

**Important limitations:** Delivery has not been verified against live Gmail or Aurora in this handoff. Delivery is best-effort in the Node.js process; messages can remain `queued` or `sending` after a process restart. Do not claim guaranteed delivery or retry behavior until a durable worker/retry job is implemented. SMTP acceptance is not proof of inbox delivery. No staff assignment-based routing is implemented; staff notifications go to the configured inbox.

## INTEX demo - Gmail
Create a Gmail App Password if the Google account allows it (two-step verification required). Never place the password in GitHub, screenshots, or chat. Configure these **environment variables** in Elastic Beanstalk (sensitive values sourced from AWS Secrets Manager):

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=YOUR_DEMO_GMAIL@gmail.com
SMTP_PASSWORD=YOUR_GMAIL_APP_PASSWORD
EMAIL_FROM=YOUR_DEMO_GMAIL@gmail.com
EMAIL_REPLY_TO=YOUR_DEMO_GMAIL@gmail.com
EMAIL_NOTIFICATION_TO=YOUR_TEAM_INBOX@gmail.com
```

The application uses built-in Node TLS over SMTP port 465; no new npm dependencies are required. Outbound TCP 465 must be allowed by the hosting network. `EMAIL_FROM` must be an address authorized by the sending provider. In development, load variables before running Node, e.g. `node --env-file=.env "SRCA-public site/combined.js"`. Do not commit `.env`.

## SRCA takeover - swap email without editing code
1. Decide which **SRCA-owned mailbox** sends acknowledgments and which mailbox receives staff notifications.
2. Obtain the SRCA mail provider's SMTP hostname, implicit-TLS port 465 support, and authorized SMTP credentials (an app password or provider-specific SMTP credential). **This implementation currently supports port 465 only.** Providers requiring OAuth2 or STARTTLS on 587 will need a transport adapter added; simply changing an address is not sufficient.
3. In AWS Secrets Manager, store or rotate the SMTP password. Configure the seven variables above in Elastic Beanstalk, replacing the demo values with SRCA's settings. Restart/redeploy the application as needed.
4. For mail sent from SRCA's **own domain**, ask its domain/DNS administrator to configure provider-specified SPF and DKIM records, plus an appropriate DMARC policy. SPF authorizes sending servers; DKIM signs mail; DMARC checks alignment and defines handling/reporting. This is separate from the course `is404.net` DNS used for the website.
5. Send a test inquiry from an address not used as the sender. Check that it appears in Aurora, the submitter gets the acknowledgment, and the staff inbox receives a notification. Inspect `inquiry_messages` states and mail-provider logs. Test failures and duplicates before production rollout.
6. Remove demo credentials, rotate any shared secrets, and verify SRCA controls the mail and AWS accounts.

## AI replies (not implemented here)
Future AI-drafted replies must remain drafts until a staff member reviews and explicitly approves them. Do not send beneficiary personal information or unconsented photos to an AI service. This auto-acknowledgment is intentionally not AI-generated.

## Operational cautions
- Do not use Gmail as SRCA's permanent sender without SRCA approval; Gmail has sending limits.
- Staff notifications deliberately omit the inquiry message body and personal email address; use the authenticated admin portal to review it.
- If SMTP is not configured, the inquiry is still saved, and a warning is logged. Add durable retry/monitoring before launch.
- The provided `EMAIL_REPLY_TO` controls replies to acknowledgment messages; it need not be the same as the SMTP sender.

## Standalone SMTP verification (no Aurora required)

1. In the repository root, create a private `.env` file using `.env.email.example` as a guide. Never commit or share this file.
2. Set `SMTP_PASSWORD` to a Google App Password for `notifications.upnext@gmail.com` (not the normal Google account password).
3. Run `node --env-file=.env test-email.js YOUR_OWN_EMAIL@example.com`.
4. Confirm the command reports SMTP acceptance and the message arrives. This does not test inquiry submission or database logging.
5. On AWS Elastic Beanstalk, configure equivalent environment properties using an approved secret-management approach, then submit an actual inquiry to test end-to-end delivery.

Staff notification email is optional: leave `EMAIL_NOTIFICATION_TO` unset to disable it. The application still requires its database connection for normal inquiry submission. An SMTP-accepted message is not a guarantee of inbox placement.
