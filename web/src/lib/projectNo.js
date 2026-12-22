// 21 Dec 2026: projects are shown by job number; the PRJ code is only used when none is saved.
export const projectNo = (p) => p?.jobNumber || p?.code || '';
