// 29 Dec 2026: the four founding directors, identified by login email. The project
// directory's "Common contacts" (Managing Director, Jt. Managing Director, the two
// Directors) and the revision notice both read this one list.
export const FOUNDING_DIRECTORS = {
  managingDirector: { name: 'K. Srinivasa Reddy', email: 'reddy@designtreeconsultants.com' },
  jtManagingDirector: { name: 'B.O. Prasanna Kumar', email: 'prasanna@designtreeconsultants.com' },
  pruthviraj: { name: 'B.E. Pruthviraj', email: 'pruthviraj@designtreeconsultants.com' },
  manjunath: { name: 'B. Manjunath', email: 'manjunath@designtreeconsultants.com' },
};
export const FOUNDING_DIRECTOR_EMAILS = Object.values(FOUNDING_DIRECTORS).map((d) => d.email);
// 30 Dec 2026: two of the four hold the Executive Director role, which other directors hold too, so the email decides.
export const isFoundingDirector = (user) => ['founding_director', 'working_director'].includes(user?.role)
  || (user?.role === 'executive_director' && FOUNDING_DIRECTOR_EMAILS.includes(String(user?.email ?? '').trim().toLowerCase()));

// The one Admin login that is told about revisions (the other Admin logins are not).
export const REVISION_ADMIN_EMAIL = 'admin@designtreeconsultants.com';
