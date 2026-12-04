// Provide editorial content and presentation defaults; database-backed content takes precedence where
// available.
const programs = {
    education: [
        [
            "School sponsorships",
            "As an authorized provider of Church P-13 funds, SR&C helps cover tuition from nursery through Form 7. SR&C also supplies uniforms, books and essentials to families with the greatest financial need.",
        ],
        [
            "Mentoring and further study",
            "Students receive encouragement as they learn. Where possible, SR&C supports access to higher education and vocational training.",
        ],
    ],
    "basic-needs": [
        [
            "Safe homes",
            "Repair teams improve homes for vulnerable families, including older people, widows and single parents. Structural repairs help homes withstand natural disasters.",
        ],
        [
            "Clean water and sanitation",
            "Water tanks, washing sinks and sanitation facilities help rural families access safe water and practise good hygiene.",
        ],
        [
            "Emergency relief",
            "Local Church leaders help identify families who need immediate support after a disaster.",
        ],
    ],
    "job-creation": [
        [
            "Learning through paid work",
            "SR&C’s approach is to start small businesses and employ community members. Workers can gain practical experience before managing a business of their own.",
        ],
        [
            "Employment through service",
            "The association engages local Church members on projects that support families while providing a livelihood.",
        ],
    ],
};
const icons = {
    education: "book",
    "basic-needs": "water",
    "job-creation": "leaf",
};
const actions = {
    education: "Help students stay in school",
    "basic-needs": "Support safe homes and water",
    "job-creation": "Support local livelihoods",
};
const placements = {
    home: {
        file: "home-hero.webp",
        alt: "",
        help: "Wide landscape or community project",
    },
    education: { file: "education.webp", alt: "", help: "Education program" },
    "basic-needs": {
        file: "basic-needs.webp",
        alt: "",
        help: "Water or housing project",
    },
    "job-creation": {
        file: "job-creation.webp",
        alt: "",
        help: "Local business or workplace",
    },
    founders: { file: "founders.webp", alt: "", help: "Founders" },
};
// Shared Aurora codes differ from the original standalone site codes.
const canonicalPillar = code => ({ basic_needs: 'basic-needs', jobs: 'job-creation' }[code] || code);
for (const code of ['basic_needs', 'jobs']) {
    icons[code] = icons[canonicalPillar(code)];
    actions[code] = actions[canonicalPillar(code)];
    programs[code] = programs[canonicalPillar(code)];
}
const profileDefaults = {
    mission: 'We support families through education, safe housing, clean water, humanitarian assistance and opportunities for self-reliance.',
    history: 'Solomon Rise & Care works alongside local Church leaders, donors and communities to identify needs and support families in the Solomon Islands.',
    legal_status: 'The association’s company profile lists CT 134 of 2026 under the Charitable Trust Act.'
};
const partners = [
    {
        name: 'The Lindley Family',
        public_summary: 'Founding supporters whose charitable generosity is the foundation of SR&C’s work.'
    },
    {
        name: 'The Church of Jesus Christ of Latter-day Saints',
        public_summary: 'Provides spiritual guidance and direction in extending assistance to communities.'
    },
    {
        name: 'Local Church leaders, Relief Society sisters and volunteers',
        public_summary: 'Help identify families most in need.'
    }
];
const supportPaths = [
    {
        path_key: 'donors',
        audience_label: 'Donors',
        inquiry_type_code: 'donor',
        path_copy: 'Discuss a gift for school fees, safe homes or local livelihoods.'
    },
    {
        path_key: 'universities',
        audience_label: 'Universities',
        inquiry_type_code: 'university',
        path_copy: 'Bring a student team, propose a project or offer research support.'
    },
    {
        path_key: 'businesses',
        audience_label: 'Businesses',
        inquiry_type_code: 'business',
        path_copy: 'Share equipment, mentor a team or offer practical skills.'
    }
];
const withProfileDefaults = row => Object.fromEntries(Object.entries({
    ...profileDefaults,
    ...row
}).map(([k, v]) => [k,
    (v == null || v === '') && k in profileDefaults ? profileDefaults[k] : v]));
module.exports = {
    programs,
    icons,
    actions,
    placements,
    canonicalPillar,
    profileDefaults,
    partners,
    supportPaths,
    withProfileDefaults
};
