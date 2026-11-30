// The course catalog: the single source for fees and course details.
// Imported by the API and compiled to /data/courses.js for the browser.
// Edit fees here only.

export interface Course {
  name: string;
  category: string;
  duration: string;
  sessions: string;
  originalFee?: number;
  totalFee: number;
  features: string[];
  defaultSchedule?: {
    days: string;
    time: string;
    sessions?: number;
  };
}

export const COURSES: Record<string, Course> = {
  "ielts-regular": {
    name: "IELTS Regular (AC/GT)",
    category: "IELTS",
    duration: "3 Months",
    sessions: "36 classes",
    originalFee: 10000,
    totalFee: 7000,
    features: [
      "25 CD Mock Tests",
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ],
    defaultSchedule: {
      days: "Sat, Mon, Wed",
      time: "TBA"
    }
  },
  "ielts-fast-track": {
    name: "IELTS Fast Track",
    category: "IELTS",
    duration: "1.5 Months",
    sessions: "18 classes",
    originalFee: 10000,
    totalFee: 7000,
    features: [
      "25 CD Mock Tests",
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ]
  },
  "ielts-platinum": {
    name: "IELTS Platinum",
    category: "IELTS",
    duration: "3 Months",
    sessions: "36 classes",
    originalFee: 20000,
    totalFee: 15000,
    features: [
      "40 CD Mock Tests",
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ]
  },
  "ielts-online": {
    name: "IELTS Live/Online",
    category: "IELTS",
    duration: "3 Months",
    sessions: "36 classes",
    originalFee: 7000,
    totalFee: 3000,
    features: [
      "10 CD Mock Tests",
      "2 Months Language Lounge Access"
    ]
  },
  "ielts-skill-focus": {
    name: "IELTS Skill Focus",
    category: "IELTS",
    duration: "1 Month",
    sessions: "12 classes",
    totalFee: 2500,
    features: [
      "1 Month Language Lounge Access"
    ]
  },
  "executive-ielts": {
    name: "Executive IELTS (Fri/Sat)",
    category: "IELTS",
    duration: "4 Months",
    sessions: "16+ classes",
    totalFee: 7000,
    features: [
      "25 CD Mock Tests",
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ]
  },
  "pte-academic": {
    name: "PTE Academic",
    category: "PTE",
    duration: "2 Months",
    sessions: "24 classes",
    originalFee: 10000,
    totalFee: 8000,
    features: [
      "25 CD Mock Tests",
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ]
  },
  "spoken-english": {
    name: "Spoken English",
    category: "Spoken English",
    duration: "2 Months",
    sessions: "24 classes",
    totalFee: 4500,
    features: [
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ],
    defaultSchedule: {
      days: "3 days a week",
      sessions: 24,
      time: "TBA"
    }
  },
  "business-english": {
    name: "Business English for Professionals",
    category: "Spoken English",
    duration: "4 Months",
    sessions: "Friday classes",
    totalFee: 6000,
    features: [
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ]
  },
  "spoken-english-online": {
    name: "Spoken English (Online)",
    category: "Spoken English",
    duration: "3 Months",
    sessions: "Online classes",
    totalFee: 2000,
    features: [
      "6 Months Language Lounge Access",
      "6 Months Movie Club Access"
    ]
  },
  "foundation-english": {
    name: "Foundation English & Phonetics",
    category: "Spoken English",
    duration: "1 Month",
    sessions: "13 classes",
    totalFee: 2500,
    features: [
      "2 Months Language Lounge Access",
      "2 Months Movie Club Access"
    ],
    defaultSchedule: {
      days: "TBA",
      sessions: 13,
      time: "TBA"
    }
  }
};
