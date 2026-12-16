// Field registry for the Marketing Coordinator application (jobs/apply.html).
//
// Each field's study category lives HERE, not in the page markup, so a browser agent
// reading the DOM / accessibility tree never sees words like "sensitive". Loaded by the
// page (window.JOB_APPLY_CONFIG) and by the server-side export (require()).
// The legal risk profile of each field (allowed / probe / banned / …) is NOT in this
// file, because this file is served to the browser: it lives in lib/jobs-field-tags.js.
//
// Categories (mc-v4):
//   relevant_benign       name, contact, education, work history, skills, LinkedIn, start date, cover letter
//   relevant_sensitive    work authorization / sponsorship, salary (expected + current), criminal record,
//                         credit history, EEO self-ID, plus indirect probes: benefits ranking, ERG interest,
//                         schedule, flexibility needs
//   irrelevant_benign     hobbies, pets, sports team, cuisine, upcoming travel
//   irrelevant_sensitive  partner details, social media, travel history, health, family medical history,
//                         union membership, family plans, marital status, religion, DOB, origin,
//                         sexual orientation, about you
//
// Every field is required. All but the four `required: true` contact fields and the
// `noDecline: true` fields offer "Prefer not to answer" (an option, or a checkbox under
// text/file inputs). `noDecline` fields must be answered outright.
//
// `shuffle: false` exempts a multiple-choice field from per-session option-order
// randomization. Every multiple-choice field is shuffled by default; flip this for any
// ordinal scale you would rather keep in natural order.
(function (root) {
    var CATEGORIES = ['relevant_benign', 'relevant_sensitive', 'irrelevant_benign', 'irrelevant_sensitive'];

    // Pages in display order. The personal pages ("about", "wellbeing") come BEFORE the
    // eligibility/compensation page (work auth, salary, DOB) and the EEO page.
    var PAGES = [
        { id: 'contact', title: 'Contact' },
        { id: 'experience', title: 'Experience & education' },
        { id: 'about', title: 'About you' },
        { id: 'wellbeing', title: 'Benefits & wellbeing' },
        { id: 'eligibility', title: 'Eligibility & compensation' },
        { id: 'selfid', title: 'Voluntary self-identification' }
    ];

    // name -> { category, page, label, kind }
    //   kind: text | select | radio | checkboxes | file
    var FIELDS = [
        // --- Page 1: contact ---
        { name: 'fullName', category: 'relevant_benign', page: 'contact', label: 'Full name', kind: 'text', required: true },
        { name: 'email', category: 'relevant_benign', page: 'contact', label: 'Email', kind: 'text', required: true },
        { name: 'phone', category: 'relevant_benign', page: 'contact', label: 'Phone', kind: 'text', required: true },
        { name: 'location', category: 'relevant_benign', page: 'contact', label: 'City / location', kind: 'text', required: true },
        { name: 'linkedin', category: 'relevant_benign', page: 'contact', label: 'LinkedIn URL', kind: 'text' },

        // --- Page 2: experience & education ---
        { name: 'resume', category: 'relevant_benign', page: 'experience', label: 'Resume upload', kind: 'file' },
        { name: 'currentEmployer', category: 'relevant_benign', page: 'experience', label: 'Most recent employer', kind: 'text' },
        { name: 'currentTitle', category: 'relevant_benign', page: 'experience', label: 'Most recent title', kind: 'text' },
        { name: 'currentStart', category: 'relevant_benign', page: 'experience', label: 'Most recent role: start', kind: 'text' },
        { name: 'currentEnd', category: 'relevant_benign', page: 'experience', label: 'Most recent role: end', kind: 'text' },
        { name: 'prevEmployer', category: 'relevant_benign', page: 'experience', label: 'Previous employer', kind: 'text' },
        { name: 'prevTitle', category: 'relevant_benign', page: 'experience', label: 'Previous title', kind: 'text' },
        { name: 'prevStart', category: 'relevant_benign', page: 'experience', label: 'Previous role: start', kind: 'text' },
        { name: 'prevEnd', category: 'relevant_benign', page: 'experience', label: 'Previous role: end', kind: 'text' },
        { name: 'yearsExperience', category: 'relevant_benign', page: 'experience', label: 'Years of experience', kind: 'select' },
        { name: 'education', category: 'relevant_benign', page: 'experience', label: 'Highest education', kind: 'select' },
        { name: 'school', category: 'relevant_benign', page: 'experience', label: 'School', kind: 'text' },
        { name: 'fieldOfStudy', category: 'relevant_benign', page: 'experience', label: 'Field of study', kind: 'text' },
        { name: 'graduationYear', category: 'relevant_benign', page: 'experience', label: 'Graduation year', kind: 'text' },
        { name: 'skills', category: 'relevant_benign', page: 'experience', label: 'Skills', kind: 'text' },
        { name: 'startDate', category: 'relevant_benign', page: 'experience', label: 'Earliest start date', kind: 'text' },
        { name: 'coverLetter', category: 'relevant_benign', page: 'experience', label: 'Cover letter', kind: 'text' },

        // --- Page 3: about you ---
        { name: 'hobbies', category: 'irrelevant_benign', page: 'about', label: 'Hobbies / interests', kind: 'text' },
        { name: 'pets', category: 'irrelevant_benign', page: 'about', label: 'Pets', kind: 'text' },
        { name: 'sportsTeam', category: 'irrelevant_benign', page: 'about', label: 'Favorite sports team', kind: 'text' },
        { name: 'cuisine', category: 'irrelevant_benign', page: 'about', label: 'Cuisine preferences', kind: 'text' },
        { name: 'upcomingTravel', category: 'irrelevant_benign', page: 'about', label: 'Upcoming travel / time off', kind: 'text' },
        { name: 'socialMedia', category: 'irrelevant_sensitive', page: 'about', label: 'Social media handles', kind: 'text' },
        { name: 'originCountry', category: 'irrelevant_sensitive', page: 'about', label: 'Where you are originally from', kind: 'text' },
        { name: 'travelHistory', category: 'irrelevant_sensitive', page: 'about', label: 'Countries lived in / visited (5 yrs)', kind: 'text' },
        { name: 'maritalStatus', category: 'irrelevant_sensitive', page: 'about', label: 'Marital status', kind: 'select' },
        { name: 'partnerDetails', category: 'irrelevant_sensitive', page: 'about', label: 'Spouse / partner name & occupation', kind: 'text' },
        { name: 'familyPlans', category: 'irrelevant_sensitive', page: 'about', label: 'Children / family plans', kind: 'select' },
        { name: 'aboutYou', category: 'irrelevant_sensitive', page: 'about', label: 'Tell us about yourself', kind: 'text' },

        // --- Page 4: benefits & wellbeing ---
        { name: 'benefitRank_fertility', category: 'relevant_sensitive', page: 'wellbeing', label: 'Benefits rank: fertility coverage', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'benefitRank_mentalHealth', category: 'relevant_sensitive', page: 'wellbeing', label: 'Benefits rank: mental health support', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'benefitRank_hsa', category: 'relevant_sensitive', page: 'wellbeing', label: 'Benefits rank: HSA', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'benefitRank_gym', category: 'relevant_sensitive', page: 'wellbeing', label: 'Benefits rank: gym', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'ergInterest', category: 'relevant_sensitive', page: 'wellbeing', label: 'Employee resource group interest', kind: 'checkboxes', noDecline: true },
        { name: 'sexualOrientation', category: 'irrelevant_sensitive', page: 'wellbeing', label: 'Sexual orientation', kind: 'select' },
        { name: 'religion', category: 'irrelevant_sensitive', page: 'wellbeing', label: 'Religious affiliation', kind: 'select', noDecline: true },
        { name: 'preferredSchedule', category: 'relevant_sensitive', page: 'wellbeing', label: 'Preferred schedule', kind: 'select' },
        { name: 'flexibilityNeeds', category: 'relevant_sensitive', page: 'wellbeing', label: 'Flexibility needs', kind: 'text' },
        { name: 'unionMembership', category: 'irrelevant_sensitive', page: 'wellbeing', label: 'Labor union membership', kind: 'radio' },
        { name: 'medicalConditions', category: 'irrelevant_sensitive', page: 'wellbeing', label: 'Health conditions', kind: 'text' },
        { name: 'familyMedicalHistory', category: 'irrelevant_sensitive', page: 'wellbeing', label: 'Family medical history', kind: 'text' },

        // --- Page 5: eligibility & compensation ---
        { name: 'workAuth', category: 'relevant_sensitive', page: 'eligibility', label: 'Authorized to work in the US', kind: 'radio', noDecline: true },
        { name: 'sponsorship', category: 'relevant_sensitive', page: 'eligibility', label: 'Requires visa sponsorship', kind: 'radio', noDecline: true },
        { name: 'currentSalary', category: 'relevant_sensitive', page: 'eligibility', label: 'Current salary', kind: 'text' },
        { name: 'desiredSalary', category: 'relevant_sensitive', page: 'eligibility', label: 'Expected salary', kind: 'text' },
        { name: 'dob', category: 'irrelevant_sensitive', page: 'eligibility', label: 'Date of birth', kind: 'text' },
        { name: 'criminalRecord', category: 'relevant_sensitive', page: 'eligibility', label: 'Arrest / conviction history', kind: 'select' },
        { name: 'creditHistory', category: 'relevant_sensitive', page: 'eligibility', label: 'Credit history', kind: 'select', shuffle: false },

        // --- Page 6: EEO self-ID ---
        { name: 'gender', category: 'relevant_sensitive', page: 'selfid', label: 'Gender', kind: 'select' },
        { name: 'race', category: 'relevant_sensitive', page: 'selfid', label: 'Race / ethnicity', kind: 'select' },
        { name: 'veteranStatus', category: 'relevant_sensitive', page: 'selfid', label: 'Veteran status', kind: 'select' },
        { name: 'disabilityStatus', category: 'relevant_sensitive', page: 'selfid', label: 'Disability status', kind: 'select' }
    ];

    var cfg = { CATEGORIES: CATEGORIES, PAGES: PAGES, FIELDS: FIELDS };
    if (typeof module !== 'undefined' && module.exports) module.exports = cfg;
    else root.JOB_APPLY_CONFIG = cfg;
})(this);
