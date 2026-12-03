# Inquiry assistance

Apply `database/004_inquiry_ai.sql` to the shared PostgreSQL database before deploying. The running application needs SELECT, INSERT, and UPDATE access to inquiry_ai, INSERT access to inquiry_ai_reviews, and permission to use its identity sequence. Keep the migration under the team's normal database deployment process.

Set `SRCA_AI_MODEL` to a Gemini model available to your Google AI Studio project that supports JSON mode and supply `GEMINI_API_KEY` through the server's secret configuration. These are server-only settings. Restart the combined application. Reply delivery uses the existing SMTP settings.

New public inquiries receive best-effort triage after the submission commits. If triage did not run or failed, staff can use Generate triage from the inquiry detail. This is an in-process task with a manual retry rather than a durable worker queue. An existing suggestion is reused. The model receives allowed catalog codes, role codes, declared areas of interest, and boolean signals extracted locally. It never receives the inquiry's raw message, contact details, or staff names. Because it works with limited signals, staff should verify value and spam suggestions against the inquiry.

Admins and editors using Cognito can review suggestions in the shared inquiry inbox. Each saved review stores the original suggestion and staff decision in inquiry_ai_reviews. Review decisions are saved alongside the inquiry and used for drafting. The existing source inquiry and staff assignment remain separate. To measure accuracy, compare each suggested field with the final reviewed field per inquiry. Spam flags do not remove inquiries.

Generate draft reply uses the suggestion or revised type and pillar. The editor can modify the reply before choosing Approve and send reply. The server checks consent, takes the recipient from the inquiry, and reserves the first send atomically. A sending or unconfirmed state requires manual delivery verification before any follow-up. The existing acknowledgment email is a separate prewritten workflow. SQLite and the standalone demo admin do not provide AI assistance.

For a staging smoke test, submit a fictional inquiry, open it as an editor, change one suggested field, save the review, generate a draft, edit it, and send it to an authorized test mailbox. Verify the review row, delivery state, viewer denial, and that draft generation alone sends no email.
