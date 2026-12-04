# SR&C visual editor expansion

This update extends the existing Aurora-backed draft/publish editor to the public pages for Our Businesses, University Project Board, Get Involved, Inquiry Form, and Privacy, in addition to the previously supported Home, About, Our Work, Impact Map, Contact, and Accountability pages.

The Explore menu in the visual preview now uses the website's native details/summary behavior; selecting an available public page link switches the editor to that page.

For safety, this update edits explanatory content, not submitted inquiries, contact details, individual project/business records, or form controls. The business page's featured photo and the university board's optional featured photo can be selected through the existing media picker. Some existing images and dynamic/detail pages remain outside this editor and require further integration to fulfill an unrestricted 'every image on every page' goal.

Deployment: deploy a root-level Beanstalk ZIP. The database must allow the application role to read and write the existing pages/page_revisions/page_sections tables. No new database schema is included. Test draft save, refresh, publish, rollback, image selection, and form submissions before treating the release as verified. No live AWS integration test has been performed here.
