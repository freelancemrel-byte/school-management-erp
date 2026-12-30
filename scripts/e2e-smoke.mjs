#!/usr/bin/env node
/** End-to-end smoke test against a running API (seeded DB). Usage: API_URL=http://localhost:4000/api/v1 node scripts/e2e-smoke.mjs */
const BASE = process.env.API_URL || 'http://localhost:4000/api/v1';
let pass = 0, fail = 0;
function check(name, cond, extra = '') { if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); } }
async function req(method, path, { token, body } = {}) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, headers: r.headers };
}
// Seeded demo users have mustChangePassword=true: the API blocks every route
// except change-password/me/logout until the password is changed. Log in,
// change to a smoke password, log in again; restore the demo password at the
// end so the script is re-runnable against the same seeded DB.
const DEMO_PW = 'ChangeMe@123';
const SMOKE_PW = 'SmokeTest@123';
const changedUsers = [];
async function login(email) {
  let r = await req('POST', '/auth/login', { body: { email, password: DEMO_PW } });
  if (!r.json.accessToken) {
    // A previous run may have left the smoke password in place.
    r = await req('POST', '/auth/login', { body: { email, password: SMOKE_PW } });
    if (r.json.accessToken && !changedUsers.includes(email)) changedUsers.push(email);
    return r.json;
  }
  if (r.json.user?.mustChangePassword) {
    const blocked = await req('GET', '/students', { token: r.json.accessToken });
    check(`mustChangePassword blocks APIs (${email})`, blocked.status === 403, 'status=' + blocked.status);
    const ch = await req('POST', '/auth/change-password', {
      token: r.json.accessToken, body: { currentPassword: DEMO_PW, newPassword: SMOKE_PW },
    });
    check(`forced password change (${email})`, ch.status < 300, JSON.stringify(ch.json).slice(0, 150));
    changedUsers.push(email);
    r = await req('POST', '/auth/login', { body: { email, password: SMOKE_PW } });
  }
  return r.json;
}
async function restoreDemoPasswords() {
  for (const email of changedUsers) {
    const r = await req('POST', '/auth/login', { body: { email, password: SMOKE_PW } });
    if (r.json.accessToken) {
      await req('POST', '/auth/change-password', {
        token: r.json.accessToken, body: { currentPassword: SMOKE_PW, newPassword: DEMO_PW },
      });
    }
  }
}

console.log('School ERP e2e smoke:', BASE);
check('health', (await req('GET', '/health')).status === 200);
check('unauthenticated blocked', (await req('GET', '/students')).status === 401);
const admin = await login('admin@school.local');
check('admin login', !!admin.accessToken && admin.user.role === 'SUPER_ADMIN');
const A = admin.accessToken;
const stats = await req('GET', '/dashboard/stats', { token: A });
check('dashboard stats', stats.status === 200 && JSON.stringify(stats.json).includes('30'), JSON.stringify(stats.json).slice(0, 200));
const students = await req('GET', '/students?page=1&pageSize=5', { token: A });
check('students list paginated', students.json.total >= 30 && students.json.data.length === 5);
const student = students.json.data[0];
// Admission -> approve -> student
const adm = await req('POST', '/admissions', { token: A, body: { firstName: 'Test', lastName: 'Child', dateOfBirth: '2016-05-01', gender: 'FEMALE', parentName: 'Test Parent', parentPhone: '9999999999', parentEmail: 'tp@example.com', status: 'APPLIED' } });
check('admission create', adm.status === 201, JSON.stringify(adm.json).slice(0, 200));
if (adm.json.id) {
  const classes = await req('GET', '/classes?pageSize=1', { token: A });
  const sections = await req('GET', '/sections?pageSize=1', { token: A });
  const appr = await req('POST', `/admissions/${adm.json.id}/approve`, { token: A, body: { classId: classes.json.data[0]?.id, sectionId: sections.json.data[0]?.id } });
  check('admission approve creates student', appr.status < 300, JSON.stringify(appr.json).slice(0, 200));
}
// Attendance bulk
const enrollments = await req('GET', '/enrollments?pageSize=5', { token: A });
const att = await req('POST', '/attendance/bulk', { token: A, body: { date: new Date().toISOString().slice(0, 10), records: (enrollments.json.data || []).map((e, i) => ({ studentId: e.studentId, status: i === 0 ? 'ABSENT' : 'PRESENT' })) } });
check('attendance bulk', att.status < 300, JSON.stringify(att.json).slice(0, 200));
// Fees: invoice generate -> payment idempotent -> receipt data
const feeStructures = await req('GET', '/fee-structures?pageSize=1', { token: A });
const inv = await req('POST', '/invoices/generate', { token: A, body: { studentId: student.id, feeStructureId: feeStructures.json.data[0]?.id, dueDate: '2027-01-31' } });
check('invoice generate', inv.status < 300 && !!inv.json.id, JSON.stringify(inv.json).slice(0, 200));
if (inv.json.id) {
  const key = 'smoke-' + Date.now();
  const p1 = await req('POST', '/payments', { token: A, body: { invoiceId: inv.json.id, amount: 100, method: 'CASH', idempotencyKey: key } });
  const p2 = await req('POST', '/payments', { token: A, body: { invoiceId: inv.json.id, amount: 100, method: 'CASH', idempotencyKey: key } });
  check('payment idempotent (same id)', p1.json.id && p1.json.id === p2.json.id, `${p1.json.id} vs ${p2.json.id}`);
}
// Exam -> marks -> compute -> report card
const exams = await req('GET', '/examinations?pageSize=1', { token: A });
if (exams.json.data[0]) {
  const comp = await req('POST', `/examinations/${exams.json.data[0].id}/compute-results`, { token: A, body: {} });
  check('compute results', comp.status < 300, JSON.stringify(comp.json).slice(0, 150));
  const rc = await req('GET', `/students/${student.id}/report-card?examinationId=${exams.json.data[0].id}`, { token: A });
  check('report card', rc.status === 200, JSON.stringify(rc.json).slice(0, 150));
}
// Certificate issue + public verify
const cert = await req('POST', '/certificates/issue', { token: A, body: { studentId: student.id, type: 'BONAFIDE' } });
check('certificate issue', cert.status < 300 && !!cert.json.certificateNumber, JSON.stringify(cert.json).slice(0, 200));
if (cert.json.certificateNumber) {
  const v = await req('GET', `/certificates/verify/${encodeURIComponent(cert.json.certificateNumber)}`);
  check('certificate public verify', v.status === 200 && v.json.valid === true && !('studentName' in v.json), JSON.stringify(v.json).slice(0, 150));
}
// Announcement publish -> notifications
const ann = await req('POST', '/announcements', { token: A, body: { title: 'Smoke notice', body: 'Hello school', audience: 'ALL' } });
if (ann.json.id) {
  const pub = await req('POST', `/announcements/${ann.json.id}/publish`, { token: A, body: {} });
  check('announcement create', !!ann.json.id, JSON.stringify(ann.json).slice(0,150));
  check('announcement publish', pub.status < 300, JSON.stringify(pub.json).slice(0, 150));
}
// RBAC: librarian cannot collect fees / create users
const lib = await login('librarian@school.local');
check('librarian login', !!lib.accessToken);
const denied = await req('POST', '/users', { token: lib.accessToken, body: { email: 'x@x.local', password: 'Password@123', firstName: 'X', lastName: 'Y' } });
check('RBAC denial (librarian create user)', denied.status === 403, 'status=' + denied.status);
// Parent IDOR
const parent = await login('parent@school.local');
const children = await req('GET', '/me/children', { token: parent.accessToken });
check('parent children', children.status === 200 && (children.json.data || children.json).length >= 1, JSON.stringify(children.json).slice(0, 150));
const other = students.json.data.find((s) => !(children.json.data || []).some((c) => (c.id || c.studentId) === s.id));
if (other) {
  const idor = await req('GET', `/me/attendance?studentId=${other.id}`, { token: parent.accessToken });
  check('parent IDOR blocked', idor.status === 403, 'status=' + idor.status);
}
// Reports CSV
const rep = await req('GET', '/reports/students?format=csv', { token: A });
check('reports CSV', rep.status === 200 && String(rep.json).includes(','), String(rep.json).slice(0, 100));
// Swagger
const sw = await fetch(BASE.replace('/api/v1', '') + '/api/docs');
check('swagger docs', sw.status === 200);

await restoreDemoPasswords();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
