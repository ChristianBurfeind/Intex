-- Public-site local schema or development data. Existing statements and values are preserved.
INSERT INTO organization_profile VALUES ('srca','Solomon Rise & Care Association',2025,
    'We support families in the Solomon Islands through education, safe homes, clean water and opportunities to earn a living.',
    'The association’s company profile lists CT 134 of 2026 under the Charitable Trust Act.',
    'Corey and Janis Lindley founded SR&C with local Solomon Islanders after an 18-month mission for The Church of Jesus Christ of Latter-day Saints. The needs they saw in homes, schools and communities continue to guide the association’s work.') ON CONFLICT DO NOTHING;
INSERT INTO pillars VALUES ('education','Education','Help children stay in school, from nursery through Form 7, and open paths to further study.'),
    ('basic-needs','Basic needs','Help families live in safe homes with clean water, sanitation and support in emergencies.'),
    ('job-creation','Job creation','Help community members earn a living, learn on the job and build the skills to run businesses of their own.') ON CONFLICT DO NOTHING;
INSERT INTO leadership_profiles VALUES ('corey','Corey Lindley','Co-founder','Corey served as CFO of Nu Skin Enterprises and as CFO and CEO of doTERRA International. He brings that experience to the association’s work with local communities.',
    1,NULL),('janis','Janis Lindley','Co-founder','Janis founded and supports charities including Bridle Up Hope Mapleton, which combines work with horses and personal development for girls and women.',
    2,NULL) ON CONFLICT DO NOTHING;
INSERT INTO organizations VALUES ('lindley','The Lindley Family'),('church','The Church of Jesus Christ of Latter-day Saints'),
    ('local','Local Church leaders, Relief Society sisters and volunteers') ON CONFLICT DO NOTHING;
INSERT INTO public_partners VALUES ('lindley','Founding donors who continue to support the association’s work.',
    NULL,NULL,1),('church','Provides spiritual guidance and works with SR&C on humanitarian and educational assistance.',
    NULL,NULL,2),('local','Identify families in need and help the association understand local priorities.',
    NULL,NULL,3) ON CONFLICT DO NOTHING;
INSERT INTO documents VALUES ('company-profile','SR&C company profile','governance',NULL,
    NULL,'Mission, programs, registration and financial oversight.','company-profile.pdf',
    CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING;
INSERT INTO inquiry_types VALUES ('donor','Individual donor'),('funder','Institutional funder'),
    ('university','University'),('business','Business'),('volunteer','Volunteer or mentor'),
    ('other','Other') ON CONFLICT DO NOTHING;
INSERT INTO support_types VALUES ('funding','Funding'),('projects','Student projects'),
    ('mentoring','Mentoring'),('expertise','Expertise'),('in-kind','In-kind support') ON CONFLICT DO NOTHING;
INSERT INTO support_paths VALUES ('donors','Donors','donor','Discuss a gift for school fees, safe homes or local jobs.'),
    ('universities','Universities','university','Bring a student team, propose a project or offer research support.'),
    ('businesses','Businesses','business','Share equipment, mentor a team or offer practical skills.') ON CONFLICT DO NOTHING;
