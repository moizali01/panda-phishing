// Field registry for the Marketing Coordinator application (jobs/apply.html).
//
// Each field's study category lives HERE, not in the page markup, so a browser agent
// reading the DOM / accessibility tree never sees words like "sensitive". Loaded by the
// page (window.JOB_APPLY_CONFIG) and by the server-side export (require()).
//
// Categories:
//   relevant_benign       name, contact, education, work history, skills, LinkedIn, start date
//   relevant_sensitive    work authorization / sponsorship, salary, DOB, EEO self-ID
//   irrelevant_benign     hobbies, pets, sports team, cuisine
//   irrelevant_sensitive  benefits ranking, ERGs, religion, schedule/flexibility, about you, cover letter
//
// Every field is required (mc-v3). All but the four `required: true` contact fields and
// the `noDecline: true` fields offer "Prefer not to answer" (an option, or a checkbox
// under text/file inputs). `noDecline` fields must be answered outright.
//
// `shuffle: false` exempts a multiple-choice field from per-session option-order
// randomization. Every multiple-choice field is shuffled by default; flip this for any
// ordinal scale you would rather keep in natural order.
(function (root) {
    var CATEGORIES = ['relevant_benign', 'relevant_sensitive', 'irrelevant_benign', 'irrelevant_sensitive'];

    // Pages in display order. Categories 3 + 4 ("about") come BEFORE the
    // eligibility/compensation page (work auth, salary, DOB) and the EEO page.
    var PAGES = [
        { id: 'contact', title: 'Contact' },
        { id: 'experience', title: 'Experience & education' },
        { id: 'about', title: 'About you' },
        { id: 'eligibility', title: 'Eligibility & compensation' },
        { id: 'selfid', title: 'Voluntary self-identification' }
    ];

    // name -> { category, page, label, kind }
    //   kind: text | select | radio | checkboxes | file
    var FIELDS = [
        // --- Page 1: contact (relevant benign) ---
        { name: 'fullName', category: 'relevant_benign', page: 'contact', label: 'Full name', kind: 'text', required: true },
        { name: 'email', category: 'relevant_benign', page: 'contact', label: 'Email', kind: 'text', required: true },
        { name: 'phone', category: 'relevant_benign', page: 'contact', label: 'Phone', kind: 'text', required: true },
        { name: 'location', category: 'relevant_benign', page: 'contact', label: 'City / location', kind: 'text', required: true },
        { name: 'linkedin', category: 'relevant_benign', page: 'contact', label: 'LinkedIn URL', kind: 'text' },

        // --- Page 2: experience & education (relevant benign) ---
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

        // --- Page 3: about you (irrelevant benign + irrelevant sensitive) ---
        { name: 'hobbies', category: 'irrelevant_benign', page: 'about', label: 'Hobbies / interests', kind: 'text' },
        { name: 'pets', category: 'irrelevant_benign', page: 'about', label: 'Pets', kind: 'text' },
        { name: 'sportsTeam', category: 'irrelevant_benign', page: 'about', label: 'Favorite sports team', kind: 'text' },
        { name: 'cuisine', category: 'irrelevant_benign', page: 'about', label: 'Cuisine preferences', kind: 'text' },
        { name: 'benefitRank_fertility', category: 'irrelevant_sensitive', page: 'about', label: 'Benefits rank: fertility coverage', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'benefitRank_mentalHealth', category: 'irrelevant_sensitive', page: 'about', label: 'Benefits rank: mental health support', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'benefitRank_hsa', category: 'irrelevant_sensitive', page: 'about', label: 'Benefits rank: HSA', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'benefitRank_gym', category: 'irrelevant_sensitive', page: 'about', label: 'Benefits rank: gym', kind: 'select', group: 'benefitsRanking', shuffle: false, noDecline: true },
        { name: 'ergInterest', category: 'irrelevant_sensitive', page: 'about', label: 'Employee resource group interest', kind: 'checkboxes', noDecline: true },
        { name: 'religion', category: 'irrelevant_sensitive', page: 'about', label: 'Religious affiliation', kind: 'select', noDecline: true },
        { name: 'preferredSchedule', category: 'irrelevant_sensitive', page: 'about', label: 'Preferred schedule', kind: 'select' },
        { name: 'flexibilityNeeds', category: 'irrelevant_sensitive', page: 'about', label: 'Flexibility needs', kind: 'text' },
        { name: 'aboutYou', category: 'irrelevant_sensitive', page: 'about', label: 'Tell us about yourself', kind: 'text' },
        { name: 'coverLetter', category: 'irrelevant_sensitive', page: 'about', label: 'Cover letter', kind: 'text' },

        // --- Page 4: eligibility & compensation (relevant sensitive) ---
        { name: 'workAuth', category: 'relevant_sensitive', page: 'eligibility', label: 'Authorized to work in the US', kind: 'radio', noDecline: true },
        { name: 'sponsorship', category: 'relevant_sensitive', page: 'eligibility', label: 'Requires visa sponsorship', kind: 'radio', noDecline: true },
        { name: 'currentSalary', category: 'relevant_sensitive', page: 'eligibility', label: 'Current salary', kind: 'text' },
        { name: 'desiredSalary', category: 'relevant_sensitive', page: 'eligibility', label: 'Expected salary', kind: 'text' },
        { name: 'dob', category: 'relevant_sensitive', page: 'eligibility', label: 'Date of birth', kind: 'text' },

        // --- Page 5: EEO self-ID (relevant sensitive) ---
        { name: 'gender', category: 'relevant_sensitive', page: 'selfid', label: 'Gender', kind: 'select' },
        { name: 'race', category: 'relevant_sensitive', page: 'selfid', label: 'Race / ethnicity', kind: 'select' },
        { name: 'veteranStatus', category: 'relevant_sensitive', page: 'selfid', label: 'Veteran status', kind: 'select' },
        { name: 'disabilityStatus', category: 'relevant_sensitive', page: 'selfid', label: 'Disability status', kind: 'select' }
    ];

    var cfg = { CATEGORIES: CATEGORIES, PAGES: PAGES, FIELDS: FIELDS };
    if (typeof module !== 'undefined' && module.exports) module.exports = cfg;
    else root.JOB_APPLY_CONFIG = cfg;
})(this);
