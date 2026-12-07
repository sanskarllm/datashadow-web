// Demo data. All people, numbers and IDs are fictional; Aadhaar-like numbers are random
// but carry a valid Verhoeff check digit so the classifier recognises them.
import { verhoeffDigit } from './classifier.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const digits = (r, n) => Array.from({ length: n }, () => Math.floor(r() * 10)).join('');
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function fakeAadhaar(r) {
  const base = String(2 + Math.floor(r() * 8)) + digits(r, 10);
  return (base + verhoeffDigit(base)).replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3');
}
const fakePan = (r, surname) => Array.from({ length: 3 }, () => pick(r, LETTERS)).join('') + 'P' + surname[0].toUpperCase() + digits(r, 4) + pick(r, LETTERS);
const fakePhone = (r) => `+91 ${6 + Math.floor(r() * 4)}${digits(r, 4)} ${digits(r, 5)}`;
const BANKS = ['HDFC', 'ICIC', 'SBIN', 'UTIB', 'KKBK'];

const PEOPLE = [
  { name: 'Ananya Iyer', role: 'Senior Software Engineer', department: 'Engineering', city: 'Bengaluru', street: '14, 3rd Cross, Indiranagar', pin: '560038', salary: 2850000, joinDate: '2021-04-12', dob: '1993-08-21', skills: ['React', 'TypeScript', 'Node.js', 'GraphQL'], history: [['Flipkart', 'Software Engineer', '2016-07', '2021-03']], projects: [['Atlas Payments', 'Frontend Lead', 'active'], ['Helix Design System', 'Contributor', 'completed']], notes: 'Mentors two interns. Prefers async standups.' },
  { name: 'Rohan Mehta', role: 'Engineering Manager', department: 'Engineering', city: 'Pune', street: 'B-702, Kumar Pacific, Viman Nagar', pin: '411014', salary: 4200000, joinDate: '2019-01-07', dob: '1987-02-11', skills: ['Java', 'Kubernetes', 'AWS', 'People Management'], history: [['Infosys', 'Senior Engineer', '2010-06', '2015-12'], ['ThoughtWorks', 'Tech Lead', '2016-01', '2018-12']], projects: [['Atlas Payments', 'Engineering Manager', 'active'], ['Orion Data Platform', 'Sponsor', 'active']] },
  { name: 'Priya Nair', role: 'Data Scientist', department: 'Data', city: 'Kochi', street: 'Flat 5C, Skyline Ivy League, Kakkanad', pin: '682030', salary: 2200000, joinDate: '2022-08-01', dob: '1995-11-03', skills: ['Python', 'SQL', 'Machine Learning', 'PyTorch'], history: [['Mu Sigma', 'Decision Scientist', '2017-07', '2022-07']], projects: [['Orion Data Platform', 'ML Engineer', 'active'], ['Beacon Churn Model', 'Owner', 'active']], notes: 'Was on medical leave in March after surgery; flexible hours agreed.' },
  { name: 'Arjun Reddy', role: 'Product Designer', department: 'Design', city: 'Hyderabad', street: 'Plot 22, Road 4, Madhapur', pin: '500081', salary: 1650000, joinDate: '2023-02-15', dob: '1996-05-17', skills: ['Figma', 'UX Research', 'Prototyping'], history: [['Zomato', 'UI Designer', '2018-06', '2023-01']], projects: [['Helix Design System', 'Design Lead', 'active'], ['Atlas Payments', 'Product Designer', 'active']] },
  { name: 'Kavya Sharma', role: 'HR Business Partner', department: 'People', city: 'New Delhi', street: 'C-41, Malviya Nagar', pin: '110017', salary: 1800000, joinDate: '2020-06-22', dob: '1990-09-29', skills: ['Talent Acquisition', 'Employee Relations', 'HRIS'], history: [['Naukri', 'HR Executive', '2013-05', '2017-04'], ['Paytm', 'HR Manager', '2017-05', '2020-06']], projects: [['Quartz Onboarding Revamp', 'Owner', 'active']] },
  { name: 'Vikram Singh', role: 'Sales Lead', department: 'Sales', city: 'Mumbai', street: '12th Floor, Bandra Kurla Complex', pin: '400051', salary: 2600000, joinDate: '2018-11-05', dob: '1986-12-01', skills: ['Enterprise Sales', 'Negotiation', 'CRM'], history: [['Oracle', 'Account Executive', '2009-07', '2018-10']], projects: [['Nimbus Enterprise Launch', 'Sales Lead', 'active']] },
  { name: 'Meera Krishnan', role: 'Finance Analyst', department: 'Finance', city: 'Chennai', street: '7, Gandhi Road, Velachery', pin: '600042', salary: 1250000, joinDate: '2022-01-10', dob: '1997-03-14', skills: ['Excel', 'Financial Modelling', 'SAP'], history: [['Deloitte', 'Analyst', '2019-08', '2021-12']], projects: [['Nimbus Enterprise Launch', 'Finance Partner', 'completed']] },
  { name: 'Sameer Khan', role: 'DevOps Engineer', department: 'Engineering', city: 'Bengaluru', street: '27th Main, HSR Layout Sector 2', pin: '560102', salary: 2100000, joinDate: '2021-09-20', dob: '1994-07-07', skills: ['Kubernetes', 'Terraform', 'AWS', 'Linux'], history: [['Wipro', 'System Engineer', '2015-08', '2021-08']], projects: [['Orion Data Platform', 'Platform Engineer', 'active']] },
  { name: 'Neha Gupta', role: 'Junior Software Engineer', department: 'Engineering', city: 'Indore', street: '45, Vijay Nagar', pin: '452010', salary: 950000, joinDate: '2024-07-01', dob: '2001-01-25', skills: ['JavaScript', 'React', 'CSS'], history: [['Freelance', 'Web Developer', '2022-01', '2024-06']], projects: [['Atlas Payments', 'Frontend Engineer', 'active']] },
  { name: 'Rahul Verma', role: 'QA Engineer', department: 'Engineering', city: 'Noida', street: 'Tower 4, Sector 62', pin: '201301', salary: 1100000, joinDate: '2017-03-01', exitDate: '2021-05-31', status: 'exited', dob: '1991-04-18', skills: ['Selenium', 'Test Automation', 'Java'], history: [['HCL', 'Test Engineer', '2013-07', '2017-02']], projects: [['Atlas Payments', 'QA', 'completed']] },
  { name: 'Rahul K. Verma', role: 'Senior QA Engineer', department: 'Engineering', city: 'Noida', street: 'Tower 4, Sector 62', pin: '201301', salary: 1750000, joinDate: '2024-02-12', dob: '1991-04-18', dupOf: 9, skills: ['Cypress', 'Test Automation', 'Playwright'], history: [['HCL', 'Test Engineer', '2013-07', '2017-02'], ['Zoho', 'QA Lead', '2021-06', '2024-01']], projects: [['Beacon Churn Model', 'QA Lead', 'active']], notes: 'Rehire — previously with us 2017–2021.' },
  { name: 'Divya Menon', role: 'Operations Manager', department: 'Operations', city: 'Coimbatore', street: '18, Venkatasamy Road, RS Puram', pin: '641002', salary: 1500000, joinDate: '2020-10-19', dob: '1989-06-30', status: 'on-leave', skills: ['Vendor Management', 'Process Improvement', 'Excel'], history: [['Amazon', 'Operations Associate', '2012-06', '2020-09']], projects: [['Quartz Onboarding Revamp', 'Ops Partner', 'on-hold']] },
  { name: 'Aditya Joshi', role: 'Product Manager', department: 'Product', city: 'Pune', street: 'Phase 1, Hinjewadi', pin: '411057', salary: 3100000, joinDate: '2021-12-06', dob: '1990-10-10', skills: ['Roadmapping', 'Analytics', 'SQL', 'Stakeholder Management'], history: [['Persistent Systems', 'Business Analyst', '2013-06', '2017-08'], ['Freshworks', 'Associate Product Manager', '2017-09', '2021-11']], projects: [['Nimbus Enterprise Launch', 'Product Manager', 'active'], ['Beacon Churn Model', 'PM', 'active']] },
  { name: 'Ishaan Bose', role: 'Data Engineer', department: 'Data', city: 'Kolkata', street: 'Block GP, Salt Lake Sector V', pin: '700091', salary: 1900000, joinDate: '2023-05-08', dob: '1995-02-02', skills: ['Spark', 'Python', 'Airflow', 'SQL'], history: [['TCS', 'Data Engineer', '2017-07', '2023-04']], projects: [['Orion Data Platform', 'Data Engineer', 'active']] },
];

export function seedEmployees() {
  const r = rng(20261206);
  const now = new Date().toISOString();
  const out = [];
  PEOPLE.forEach((p, i) => {
    const [first, ...rest] = p.name.replace('K. ', '').split(' ');
    const last = rest[rest.length - 1];
    const twin = p.dupOf != null ? out[p.dupOf] : null;
    out.push({
      id: 'emp_' + crypto.randomUUID().slice(0, 8),
      name: p.name,
      role: p.role,
      department: p.department,
      status: p.status || 'active',
      joinDate: p.joinDate,
      exitDate: p.exitDate || '',
      email: `${first.toLowerCase()}.${last.toLowerCase()}${twin ? '.rehire' : ''}@acme-demo.example`,
      phone: twin ? twin.phone : fakePhone(r),
      dob: p.dob,
      address: `${p.street}, ${p.city} - ${p.pin}`,
      city: p.city,
      aadhaar: twin ? twin.aadhaar : fakeAadhaar(r),
      pan: twin ? twin.pan : fakePan(r, last),
      bankAccount: String(1 + Math.floor(r() * 9)) + digits(r, 11),
      ifsc: pick(r, BANKS) + '0' + digits(r, 6),
      salary: p.salary,
      skills: p.skills,
      workHistory: p.history.map(([company, role, from, to]) => ({ company, role, from, to })),
      projects: p.projects.map(([name, role, status]) => ({ name, role, status })),
      emergencyContact: i % 3 === 0 ? `Spouse — ${fakePhone(r)}` : '',
      notes: p.notes || '',
      createdAt: now,
      updatedAt: now,
    });
  });
  return out;
}

const sr = rng(4242);
export const SAMPLES = {
  resume: `CURRICULUM VITAE

Name: Sneha Kulkarni
Email: sneha.kulkarni92@mail.example
Phone: +91 98220 41567
Date of Birth: 14/02/1992
Aadhaar: ${fakeAadhaar(sr)}
PAN: BQKPK4821M
Address: 21, Shanti Kunj Society, Kothrud, Pune - 411038
Current Role: Senior Backend Engineer
Department: Engineering
Date of Joining: 2026-01-05
Expected CTC: ₹32 LPA
Bank A/C: 50100234567812  IFSC: HDFC0000123

Skills: Go, Kafka, PostgreSQL, Kubernetes, gRPC

Work History
Senior Backend Engineer at Razorpay (Mar 2021 - Present)
Software Engineer at Thoughtworks (Jul 2017 - Feb 2021)
Intern, Persistent Systems, Jan 2017 – Jun 2017

Active Projects
- Atlas Payments – Ledger Service Owner (active)
- Orion Data Platform – Streaming Ingestion (active)

Past Projects
- UPI Autopay Rollout – Backend Engineer (completed)

Notes: Diagnosed with asthma; prefers a ground-floor desk.`,

  joining: `EMPLOYEE JOINING FORM — CONFIDENTIAL

Full Name: Farhan Qureshi
Designation: Data Analyst
Department: Data
Date of Joining: 15/01/2026
DOB: 03-09-1998
Mobile: 9876501234
Personal Email: farhan.q98@mail.example
Aadhaar No: ${fakeAadhaar(sr)}
PAN: AKZPQ7712L
Permanent Address: 9/2 Lake View Road, Ballygunge, Kolkata - 700019
Bank Account No: 002301556789  IFSC: ICIC0000023
CTC: ₹ 14,50,000
Emergency Contact: Ayesha Qureshi (Mother) +91 98310 22110
Blood Group: B+

Experience
Business Analyst, Mu Sigma, Aug 2020 - Dec 2025
Analytics Intern at Fractal (Jan 2020 - Jul 2020)

Key Skills: SQL, Python, Tableau, Excel

Current Projects: Orion Data Platform, Beacon Churn Model`,
};
