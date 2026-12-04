# SR&C Admin Portal prototype

Run `node server.js` with Node.js 20 or newer and open http://localhost:3000. No packages are required.

1. Send a fictional inquiry through **Contact Us**.
2. Open **Staff sign-in** from the public homepage footer. On first run the terminal prints separate demo passwords for `admin`, `editor`, and `viewer`. Earlier demo accounts keep their existing passwords.
3. Enter a demo username and its password. If you lost an earlier password, stop the server and move `contacts.json.staff.json` aside before restarting to generate new credentials. Keep `contacts.json` to retain your inquiries.
4. Editors and admins can assign inquiries, change status, and add notes. Viewers can read records. Sign out to switch roles. Editors and admins can add people to a contact record. Admins can download a CSV of all primary contact records from the dashboard.

Inquiries are stored in `contacts.json` on first write. Demo account password hashes are persisted in `contacts.json.staff.json`. The server only listens on loopback. This is a local HTTP demo for fictional data. Sessions are in memory and reset on restart. MFA is deferred. Production deployment requires HTTPS and production identity provisioning. Email delivery, content management, and consent remain future work.

Admins can open **Staff** to edit display names and emails, change another account's role, or disable and re-enable access. Role and access changes sign the affected account out. Existing demo usernames and passwords carry forward. Another admin must change your own role or access.

## Team integration

- Public homepage at `/` renders the published copy on the server. `GET /api/public/content/home` returns only published copy as JSON with `headline`, `mission`, `education`, `basicNeeds`, and `jobCreation`.
- `/contact` submits to `POST /api/inquiry` with `name`, `email`, `pillar`, and `message`. Staff review submissions at `/admin`.
- `/admin/content` is the homepage editor. Admins and editors can save and publish. Viewers can read. Publishing saves a snapshot. The draft and history persist in `contacts.json.content.json`.
- Share the source with teammates. Each local server has its own data files. Keep account and application data files out of source control.

Admins and editors can add a business or project under **Content → Manage businesses and projects**. Save a draft, then publish it to `/businesses` or `/projects`. Viewers can read drafts in the staff portal. The team can fetch published records with `GET /api/public/businesses` and `GET /api/public/projects`. Listing data persists in `contacts.json.listings.json`.

Business profiles capture what the business does, headcount, start date, and progress toward self-sufficiency. Projects support a hosted HTTPS photo, alt text, a success story, and results. Photo and story fields require confirmation of documented permission.
