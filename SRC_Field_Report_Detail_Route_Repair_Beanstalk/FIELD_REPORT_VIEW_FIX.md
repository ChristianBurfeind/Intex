# Field report viewing update

## What changed
- GET/read errors now say that report loading failed instead of incorrectly saying a record could not be saved.
- A failed detail request no longer prevents opening the field report screen. When a server-side summary is available, the app shows that summary and clearly states that the full detail could not load. It does not fabricate missing detail or photographs.
- Field report headings, status, detail cards and photos have more consistent spacing, aligned with the admin detail style.

## Important: database read permissions
The field report detail endpoint queries several Aurora tables. If the database role lacks SELECT on any of these tables, full details will still fail. The server logs now include the request path and underlying error. Check the logs for a `permission denied for table ...` message, then have the database administrator verify SELECT privileges on the specific table for the application's actual role. Do not grant broad permissions without inspection. The admin portal may use different database connections or queries.

## Test after deployment
1. Open a report that previously failed in the field app; confirm the screen opens and the error is about loading, not saving.
2. Check the Elastic Beanstalk application log for `[field app] GET /api/report-detail` and any permission errors.
3. If a permission error remains, correct the minimum required SELECT privileges and retry.
4. Verify a full report's details, versions and private photos, and check desktop/mobile spacing.

No database schema or field report data was modified by this code update.
