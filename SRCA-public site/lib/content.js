const programs = {
  education: [
    [
      "School sponsorships",
      "As an authorized provider of Church P-13 funds, SRCA helps cover tuition from nursery through Form 7. SRCA also supplies uniforms, books and essentials to families with the greatest financial need.",
    ],
    [
      "Mentoring and further study",
      "Students receive encouragement as they learn. Where possible, SRCA supports access to higher education and vocational training.",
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
      "SRCA’s approach is to start small businesses and employ community members. Workers can gain practical experience before managing a business of their own.",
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
module.exports = { programs, icons, actions, placements };
