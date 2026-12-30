import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS, ROLES } from '../src/common/permissions';

const prisma = new PrismaClient();
const DEMO_PASSWORD = 'ChangeMe@123';

const DEMO_USERS: { email: string; role: string; firstName: string; lastName: string }[] = [
  { email: 'admin@school.local', role: 'SUPER_ADMIN', firstName: 'Super', lastName: 'Admin' },
  { email: 'principal@school.local', role: 'PRINCIPAL', firstName: 'Priya', lastName: 'Principal' },
  { email: 'viceprincipal@school.local', role: 'VICE_PRINCIPAL', firstName: 'Vikram', lastName: 'VicePrincipal' },
  { email: 'schooladmin@school.local', role: 'SCHOOL_ADMIN', firstName: 'Sara', lastName: 'Admin' },
  { email: 'accountant@school.local', role: 'ACCOUNTANT', firstName: 'Arun', lastName: 'Accountant' },
  { email: 'teacher@school.local', role: 'TEACHER', firstName: 'Tara', lastName: 'Teacher' },
  { email: 'hr@school.local', role: 'HR_MANAGER', firstName: 'Heena', lastName: 'HR' },
  { email: 'librarian@school.local', role: 'LIBRARIAN', firstName: 'Lata', lastName: 'Librarian' },
  { email: 'transport@school.local', role: 'TRANSPORT_MANAGER', firstName: 'Tarun', lastName: 'Transport' },
  { email: 'receptionist@school.local', role: 'RECEPTIONIST', firstName: 'Ritu', lastName: 'Receptionist' },
  { email: 'student@school.local', role: 'STUDENT', firstName: 'Aarav', lastName: 'Sharma' },
  { email: 'parent@school.local', role: 'PARENT', firstName: 'Rajesh', lastName: 'Sharma' },
];

const FIRST = ['Aarav','Ananya','Arjun','Diya','Kabir','Meera','Rohan','Sana','Vivaan','Ishita','Aditya','Kavya','Nikhil','Pooja','Rahul','Shreya','Varun','Neha','Karan','Anjali','Dev','Riya','Manav','Tanya','Yash','Simran','Om','Gauri','Aryan','Naina'];
const LAST = ['Sharma','Patel','Singh','Kumar','Gupta','Verma','Mehta','Shah','Rao','Nair'];

async function main() {
  // Demo seed creates accounts with a known password (forced change on first
  // login). Never run it against production unless explicitly opted in.
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Refusing to seed demo data in production. Set ALLOW_DEMO_SEED=true to override.');
  }
  console.log('Seeding School ERP demo data...');

  const school = await prisma.school.upsert({
    where: { code: 'GREENWOOD' },
    create: {
      name: 'Greenwood International School', code: 'GREENWOOD',
      email: 'info@greenwood.school.local', phone: '+91-9876543210',
      address: '12 Education Avenue', city: 'Bengaluru', state: 'Karnataka',
      country: 'India', postalCode: '560001', currency: 'INR', timezone: 'Asia/Kolkata',
    },
    update: { name: 'Greenwood International School', currency: 'INR', timezone: 'Asia/Kolkata' },
  });
  const schoolId = school.id;

  // Permissions + roles + matrix
  for (const name of ALL_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { name },
      create: { name, group: name.split('.')[0], description: name },
      update: { group: name.split('.')[0] },
    });
  }
  const roleByName = new Map<string, string>();
  for (const roleName of ROLES) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      create: { name: roleName, displayName: roleName.replace(/_/g, ' '), isSystem: true },
      update: { displayName: roleName.replace(/_/g, ' ') },
    });
    roleByName.set(roleName, role.id);
    const perms = ROLE_PERMISSIONS[roleName] ?? [];
    const effective = perms.includes('*') ? ALL_PERMISSIONS : [...new Set(perms)];
    for (const permName of effective) {
      const permission = await prisma.permission.findUnique({ where: { name: permName } });
      if (!permission) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }
  }

  // Demo users
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const userByEmail = new Map<string, string>();
  for (const u of DEMO_USERS) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      create: {
        schoolId, roleId: roleByName.get(u.role)!, email: u.email, passwordHash,
        firstName: u.firstName, lastName: u.lastName, mustChangePassword: true, status: 'ACTIVE',
      },
      update: { roleId: roleByName.get(u.role)!, schoolId, mustChangePassword: true },
    });
    userByEmail.set(u.email, user.id);
  }

  // Academic year + terms
  const year = await prisma.academicYear.upsert({
    where: { schoolId_name: { schoolId, name: '2026-27' } },
    create: { schoolId, name: '2026-27', startDate: new Date('2026-04-01'), endDate: new Date('2027-03-31'), isCurrent: true },
    update: { isCurrent: true },
  });
  for (const [name, start, end, current] of [
    ['Term 1', '2026-04-01', '2026-09-30', true],
    ['Term 2', '2026-10-01', '2027-03-31', false],
  ] as const) {
    await prisma.term.upsert({
      where: { academicYearId_name: { academicYearId: year.id, name } },
      create: { schoolId, academicYearId: year.id, name, startDate: new Date(start), endDate: new Date(end), isCurrent: current },
      update: { isCurrent: current },
    });
  }
  const term1 = await prisma.term.findFirst({ where: { academicYearId: year.id, name: 'Term 1' } });

  // Departments
  const deptByName = new Map<string, string>();
  for (const name of ['Mathematics', 'Science', 'English', 'Social Studies', 'Administration', 'Finance', 'Human Resources']) {
    const dept = await prisma.department.upsert({
      where: { schoolId_name: { schoolId, name } },
      create: { schoolId, name, code: name.slice(0, 4).toUpperCase() },
      update: {},
    });
    deptByName.set(name, dept.id);
  }

  // Subjects
  const subjectByName = new Map<string, string>();
  for (const [name, dept] of [['Mathematics','Mathematics'],['Science','Science'],['English','English'],['Social Studies','Social Studies'],['Hindi','English'],['Computer Science','Science']] as const) {
    const subject = await prisma.subject.upsert({
      where: { schoolId_name: { schoolId, name } },
      create: { schoolId, name, code: name.slice(0, 3).toUpperCase(), departmentId: deptByName.get(dept) },
      update: {},
    });
    subjectByName.set(name, subject.id);
  }

  // Teachers + employees
  const teacherDefs = [
    { email: 'teacher@school.local', firstName: 'Tara', lastName: 'Teacher', dept: 'Mathematics', spec: 'Mathematics' },
    { email: 'science.teacher@school.local', firstName: 'Suresh', lastName: 'Science', dept: 'Science', spec: 'Science' },
    { email: 'english.teacher@school.local', firstName: 'Emma', lastName: 'English', dept: 'English', spec: 'English' },
  ];
  const teacherIds: string[] = [];
  for (let i = 0; i < teacherDefs.length; i++) {
    const t = teacherDefs[i];
    const code = `TCH-${String(i + 1).padStart(3, '0')}`;
    const teacher = await prisma.teacher.upsert({
      where: { schoolId_employeeCode: { schoolId, employeeCode: code } },
      create: {
        schoolId, employeeCode: code, firstName: t.firstName, lastName: t.lastName, email: t.email,
        departmentId: deptByName.get(t.dept), specialization: t.spec, qualification: 'M.Ed',
        userId: userByEmail.get(t.email) ?? null, salary: 55000 + i * 5000, joiningDate: new Date('2023-06-01'),
      },
      update: { userId: userByEmail.get(t.email) ?? null },
    });
    teacherIds.push(teacher.id);
  }
  const employeeDefs = [
    { email: 'accountant@school.local', firstName: 'Arun', lastName: 'Accountant', dept: 'Finance', designation: 'Accountant', salary: 45000 },
    { email: 'hr@school.local', firstName: 'Heena', lastName: 'HR', dept: 'Human Resources', designation: 'HR Manager', salary: 60000 },
    { email: 'librarian@school.local', firstName: 'Lata', lastName: 'Librarian', dept: 'Administration', designation: 'Librarian', salary: 38000 },
    { email: 'transport@school.local', firstName: 'Tarun', lastName: 'Transport', dept: 'Administration', designation: 'Transport Manager', salary: 42000 },
    { email: 'receptionist@school.local', firstName: 'Ritu', lastName: 'Receptionist', dept: 'Administration', designation: 'Receptionist', salary: 30000 },
    { email: 'principal@school.local', firstName: 'Priya', lastName: 'Principal', dept: 'Administration', designation: 'Principal', salary: 120000 },
  ];
  for (let i = 0; i < employeeDefs.length; i++) {
    const e = employeeDefs[i];
    const code = `EMP-${String(i + 1).padStart(3, '0')}`;
    await prisma.employee.upsert({
      where: { schoolId_employeeCode: { schoolId, employeeCode: code } },
      create: {
        schoolId, employeeCode: code, firstName: e.firstName, lastName: e.lastName, email: e.email,
        departmentId: deptByName.get(e.dept), designation: e.designation, salary: e.salary,
        userId: userByEmail.get(e.email) ?? null, joiningDate: new Date('2022-04-01'),
      },
      update: { userId: userByEmail.get(e.email) ?? null, salary: e.salary },
    });
  }

  // Classes 1-10 (seed at least 6; seed all 10) with sections A/B
  const classByLevel = new Map<number, { id: string; sections: Record<string, string> }>();
  for (let level = 1; level <= 10; level++) {
    const cls = await prisma.class.upsert({
      where: { schoolId_academicYearId_name: { schoolId, academicYearId: year.id, name: `Class ${level}` } },
      create: { schoolId, academicYearId: year.id, name: `Class ${level}`, level },
      update: { level },
    });
    const sections: Record<string, string> = {};
    for (const secName of ['A', 'B']) {
      const section = await prisma.section.upsert({
        where: { classId_name: { classId: cls.id, name: secName } },
        create: { schoolId, classId: cls.id, name: secName, capacity: 40, roomNumber: `${level}${secName === 'A' ? '01' : '02'}`, classTeacherId: teacherIds[0] },
        update: {},
      });
      sections[secName] = section.id;
    }
    classByLevel.set(level, { id: cls.id, sections });
    // Class-subjects with teacher rotation
    const subjects = [...subjectByName.entries()];
    for (let s = 0; s < subjects.length; s++) {
      await prisma.classSubject.upsert({
        where: { classId_subjectId: { classId: cls.id, subjectId: subjects[s][1] } },
        create: { schoolId, classId: cls.id, subjectId: subjects[s][1], teacherId: teacherIds[s % teacherIds.length], periodsPerWeek: 5 },
        update: { teacherId: teacherIds[s % teacherIds.length] },
      });
    }
  }

  // Grade scales
  for (const [grade, min, max] of [['A+',90,100],['A',80,89.99],['B+',70,79.99],['B',60,69.99],['C',50,59.99],['D',40,49.99],['E',33,39.99],['F',0,32.99]] as const) {
    await prisma.gradeScale.upsert({
      where: { schoolId_name_grade: { schoolId, name: 'Default', grade } },
      create: { schoolId, name: 'Default', grade, minPercentage: min, maxPercentage: max },
      update: { minPercentage: min, maxPercentage: max },
    });
  }

  // ~30 students with parents + links + enrollments (5 per class, classes 5-10)
  const studentIds: string[] = [];
  for (let i = 0; i < 30; i++) {
    const level = 5 + Math.floor(i / 5); // classes 5..10
    const cls = classByLevel.get(level)!;
    const sectionName = i % 2 === 0 ? 'A' : 'B';
    const admissionNumber = `ADM-2026-${String(i + 1).padStart(4, '0')}`;
    const firstName = FIRST[i]; const lastName = LAST[i % LAST.length];
    const isDemoStudent = i === 0;
    const student = await prisma.student.upsert({
      where: { schoolId_admissionNumber: { schoolId, admissionNumber } },
      create: {
        schoolId, classId: cls.id, sectionId: cls.sections[sectionName], admissionNumber,
        rollNumber: String((i % 5) + 1), firstName: isDemoStudent ? 'Aarav' : firstName,
        lastName: isDemoStudent ? 'Sharma' : lastName,
        email: isDemoStudent ? 'student@school.local' : `student${i + 1}@school.local`,
        gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
        dateOfBirth: new Date(2016 - Math.floor(level / 2), i % 12, (i % 27) + 1),
        admissionDate: new Date('2026-04-05'), status: 'ACTIVE',
        userId: isDemoStudent ? userByEmail.get('student@school.local') : null,
      },
      update: { classId: cls.id, sectionId: cls.sections[sectionName], userId: isDemoStudent ? userByEmail.get('student@school.local') : undefined },
    });
    studentIds.push(student.id);
    await prisma.enrollment.upsert({
      where: { studentId_academicYearId: { studentId: student.id, academicYearId: year.id } },
      create: { schoolId, studentId: student.id, classId: cls.id, sectionId: cls.sections[sectionName], academicYearId: year.id, rollNumber: student.rollNumber, status: 'ENROLLED' },
      update: { classId: cls.id, sectionId: cls.sections[sectionName] },
    });
    // Parent (demo parent linked to first two students)
    const parentEmail = isDemoStudent || i === 1 ? 'parent@school.local' : `parent${i + 1}@school.local`;
    let parent = await prisma.parent.findFirst({ where: { schoolId, email: parentEmail } });
    if (!parent) {
      parent = await prisma.parent.create({
        data: {
          schoolId, firstName: isDemoStudent || i === 1 ? 'Rajesh' : `Parent${i + 1}`,
          lastName: student.lastName, email: parentEmail, phone: `+91-90000000${String(i).padStart(2, '0')}`,
          relation: 'Father', occupation: 'Engineer',
          userId: parentEmail === 'parent@school.local' ? userByEmail.get('parent@school.local') : null,
        },
      });
    } else if (parentEmail === 'parent@school.local' && !parent.userId) {
      parent = await prisma.parent.update({ where: { id: parent.id }, data: { userId: userByEmail.get('parent@school.local') } });
    }
    await prisma.parentStudent.upsert({
      where: { parentId_studentId: { parentId: parent.id, studentId: student.id } },
      create: { schoolId, parentId: parent.id, studentId: student.id, relation: 'Father', isPrimary: true },
      update: {},
    });
  }

  // Fee structures + items (per seeded class band)
  for (const level of [5, 6, 7, 8, 9, 10]) {
    const cls = classByLevel.get(level)!;
    const structure = await prisma.feeStructure.upsert({
      where: { schoolId_name_classId: { schoolId, name: `Class ${level} Monthly Fees`, classId: cls.id } },
      create: { schoolId, academicYearId: year.id, classId: cls.id, name: `Class ${level} Monthly Fees`, frequency: 'MONTHLY' },
      update: {},
    });
    const items: [string, number][] = [['Tuition Fee', 4000 + level * 200], ['Transport Fee', 1200], ['Library Fee', 300], ['Activity Fee', 500]];
    for (const [name, amount] of items) {
      const existing = await prisma.feeItem.findFirst({ where: { feeStructureId: structure.id, name } });
      if (!existing) await prisma.feeItem.create({ data: { schoolId, feeStructureId: structure.id, name, amount } });
    }
  }

  // Sample invoice for demo student
  const demoStudentId = studentIds[0];
  const class5 = classByLevel.get(5)!;
  const feeStructure = await prisma.feeStructure.findFirst({ where: { schoolId, classId: class5.id }, include: { items: true } });
  if (feeStructure && !(await prisma.invoice.findFirst({ where: { schoolId, invoiceNumber: 'INV-2026-00001' } }))) {
    const total = feeStructure.items.reduce((s, i) => s + Number(i.amount), 0);
    await prisma.invoice.create({
      data: {
        schoolId, studentId: demoStudentId, feeStructureId: feeStructure.id,
        invoiceNumber: 'INV-2026-00001', dueDate: new Date(Date.now() + 15 * 86400000),
        subtotal: total, total, status: 'UNPAID',
        items: { create: feeStructure.items.map((i) => ({ schoolId, name: i.name, quantity: 1, unitAmount: i.amount, amount: i.amount })) },
      },
    });
  }

  // Books + copies
  const bookDefs: [string, string, string][] = [
    ['Mathematics Class 5', 'R.D. Sharma', '978-001'], ['Science Explorer', 'NCERT', '978-002'],
    ['English Grammar in Use', 'Raymond Murphy', '978-003'], ['The Jungle Book', 'Rudyard Kipling', '978-004'],
    ['Computer Fundamentals', 'Pradeep Sinha', '978-005'],
  ];
  for (let i = 0; i < bookDefs.length; i++) {
    const [title, author, isbn] = bookDefs[i];
    const book = await prisma.book.upsert({
      where: { schoolId_isbn: { schoolId, isbn } },
      create: { schoolId, title, author, isbn, category: 'Textbook', totalCopies: 3, price: 450 },
      update: {},
    });
    for (let c = 1; c <= 3; c++) {
      const barcode = `BK-${String(i + 1).padStart(3, '0')}-${c}`;
      await prisma.bookCopy.upsert({
        where: { schoolId_barcode: { schoolId, barcode } },
        create: { schoolId, bookId: book.id, barcode, status: 'AVAILABLE', shelfLocation: `A${i + 1}` },
        update: {},
      });
    }
  }

  // Drivers, vehicles, routes, stops
  const driver = await prisma.driver.upsert({
    where: { schoolId_licenseNumber: { schoolId, licenseNumber: 'DL-2026-001' } },
    create: { schoolId, firstName: 'Mohan', lastName: 'Driver', phone: '+91-9111111111', licenseNumber: 'DL-2026-001' },
    update: {},
  });
  const vehicle = await prisma.vehicle.upsert({
    where: { schoolId_registrationNumber: { schoolId, registrationNumber: 'KA-01-AB-1234' } },
    create: { schoolId, registrationNumber: 'KA-01-AB-1234', type: 'BUS', make: 'Tata', model: 'Starbus', capacity: 40, driverId: driver.id },
    update: { driverId: driver.id },
  });
  const route = await prisma.route.upsert({
    where: { schoolId_name: { schoolId, name: 'Route 1 - North' } },
    create: { schoolId, name: 'Route 1 - North', vehicleId: vehicle.id, startPoint: 'School', endPoint: 'Hebbal', distanceKm: 12.5, monthlyFee: 1200 },
    update: { vehicleId: vehicle.id },
  });
  const stopNames = ['School Gate', 'MG Road', 'Indiranagar', 'Hebbal'];
  let firstStopId: string | null = null;
  for (let i = 0; i < stopNames.length; i++) {
    let stop = await prisma.routeStop.findFirst({ where: { routeId: route.id, name: stopNames[i] } });
    if (!stop) {
      stop = await prisma.routeStop.create({
        data: { schoolId, routeId: route.id, name: stopNames[i], sequence: i + 1, pickupTime: `07:${String(i * 10).padStart(2, '0')}`, dropTime: `15:${String(i * 10).padStart(2, '0')}` },
      });
    }
    if (i === 1) firstStopId = stop.id;
  }
  await prisma.transportAllocation.upsert({
    where: { studentId_routeId: { studentId: demoStudentId, routeId: route.id } },
    create: { schoolId, studentId: demoStudentId, routeId: route.id, routeStopId: firstStopId, status: 'ACTIVE' },
    update: {},
  });

  // Timetable sample for Class 5-A (Mon-Fri, 6 periods)
  let timetable = await prisma.timetable.findFirst({ where: { schoolId, classId: class5.id, sectionId: class5.sections.A } });
  if (!timetable) {
    timetable = await prisma.timetable.create({
      data: { schoolId, classId: class5.id, sectionId: class5.sections.A, academicYearId: year.id, name: 'Class 5-A Timetable', isActive: true },
    });
  }
  const subjectList = [...subjectByName.values()];
  const existingEntries = await prisma.timetableEntry.count({ where: { timetableId: timetable.id } });
  if (!existingEntries) {
    for (let day = 1; day <= 5; day++) {
      for (let period = 1; period <= 6; period++) {
        await prisma.timetableEntry.create({
          data: {
            schoolId, timetableId: timetable.id, classId: class5.id, sectionId: class5.sections.A,
            subjectId: subjectList[(day + period) % subjectList.length],
            teacherId: teacherIds[(day + period) % teacherIds.length],
            dayOfWeek: day, period,
            startTime: `${String(8 + period).padStart(2, '0')}:00`, endTime: `${String(8 + period).padStart(2, '0')}:45`,
            roomNumber: '501',
          },
        });
      }
    }
  }

  // Examination + schedules + sample marks for Class 5 students
  let exam = await prisma.examination.findFirst({ where: { schoolId, name: 'Term 1 Examination', classId: class5.id } });
  if (!exam) {
    exam = await prisma.examination.create({
      data: {
        schoolId, academicYearId: year.id, termId: term1?.id, classId: class5.id,
        name: 'Term 1 Examination', type: 'TERM', status: 'MARKS_ENTRY',
        startDate: new Date('2026-09-15'), endDate: new Date('2026-09-25'),
      },
    });
  }
  for (const subjectId of subjectList) {
    await prisma.examSchedule.upsert({
      where: { examinationId_subjectId_classId: { examinationId: exam.id, subjectId, classId: class5.id } },
      create: { schoolId, examinationId: exam.id, subjectId, classId: class5.id, maxMarks: 100, passingMarks: 33, date: new Date('2026-09-15') },
      update: {},
    });
  }
  const class5Students = studentIds.slice(0, 5);
  for (let s = 0; s < class5Students.length; s++) {
    for (let sub = 0; sub < subjectList.length; sub++) {
      const marksObtained = 55 + ((s * 7 + sub * 11) % 45);
      await prisma.mark.upsert({
        where: { examinationId_studentId_subjectId: { examinationId: exam.id, studentId: class5Students[s], subjectId: subjectList[sub] } },
        create: { schoolId, examinationId: exam.id, studentId: class5Students[s], subjectId: subjectList[sub], marksObtained, maxMarks: 100 },
        update: { marksObtained },
      });
    }
  }

  // Homework + assignment sample
  if (!(await prisma.homework.findFirst({ where: { schoolId, title: 'Chapter 4 Exercises' } }))) {
    await prisma.homework.create({
      data: {
        schoolId, classId: class5.id, sectionId: class5.sections.A,
        subjectId: subjectByName.get('Mathematics'), teacherId: teacherIds[0],
        title: 'Chapter 4 Exercises', description: 'Complete questions 1-10 from Chapter 4.',
        dueDate: new Date(Date.now() + 3 * 86400000),
      },
    });
  }
  if (!(await prisma.assignment.findFirst({ where: { schoolId, title: 'Science Project: Water Cycle' } }))) {
    await prisma.assignment.create({
      data: {
        schoolId, classId: class5.id, sectionId: class5.sections.A,
        subjectId: subjectByName.get('Science'), teacherId: teacherIds[1],
        title: 'Science Project: Water Cycle', description: 'Create a labelled diagram of the water cycle.',
        maxMarks: 50, dueDate: new Date(Date.now() + 7 * 86400000), status: 'OPEN',
      },
    });
  }

  // Certificate template
  await prisma.certificateTemplate.upsert({
    where: { schoolId_name: { schoolId, name: 'Bonafide Certificate' } },
    create: {
      schoolId, name: 'Bonafide Certificate', type: 'BONAFIDE',
      bodyTemplate: 'This is to certify that {{studentName}} is a bonafide student of Greenwood International School.',
      signatoryName: 'Priya Principal', signatoryTitle: 'Principal',
    },
    update: {},
  });

  // Announcements (published) + notifications for demo users
  const announcements: [string, string, string][] = [
    ['Welcome to Greenwood', 'Welcome to the new academic year 2026-27 at Greenwood International School.', 'ALL'],
    ['Parent-Teacher Meeting', 'PTM for Classes 5-10 will be held on Saturday at 10 AM in the main hall.', 'PARENT'],
    ['Term 1 Examination Schedule', 'Term 1 examinations begin on 15 September. Please check the timetable.', 'ALL'],
  ];
  for (const [title, body, audience] of announcements) {
    let ann = await prisma.announcement.findFirst({ where: { schoolId, title } });
    if (!ann) {
      ann = await prisma.announcement.create({
        data: { schoolId, title, body, audience, status: 'PUBLISHED', publishedAt: new Date(), createdById: userByEmail.get('principal@school.local') },
      });
      for (const email of ['parent@school.local', 'student@school.local', 'teacher@school.local']) {
        await prisma.notification.create({
          data: { schoolId, userId: userByEmail.get(email)!, title, body, type: 'ANNOUNCEMENT', channel: 'IN_APP' },
        });
      }
    }
  }

  // Sample enquiry / admission / visitor / expense / supplier / inventory
  if (!(await prisma.enquiry.findFirst({ where: { schoolId, email: 'enquiry@example.com' } }))) {
    await prisma.enquiry.create({
      data: { schoolId, parentName: 'Demo Parent', studentName: 'Demo Child', email: 'enquiry@example.com', phone: '+91-9222222222', classInterested: 'Class 6', source: 'Website', status: 'NEW' },
    });
  }
  if (!(await prisma.admission.findFirst({ where: { schoolId, parentEmail: 'admission@example.com' } }))) {
    await prisma.admission.create({
      data: {
        schoolId, firstName: 'New', lastName: 'Applicant', gender: 'FEMALE',
        parentName: 'Applicant Parent', parentEmail: 'admission@example.com', parentPhone: '+91-9333333333',
        classId: classByLevel.get(6)!.id, sectionId: classByLevel.get(6)!.sections.A,
        academicYearId: year.id, status: 'APPLIED',
      },
    });
  }
  const supplier = await prisma.supplier.upsert({
    where: { schoolId_name: { schoolId, name: 'EduSupplies Pvt Ltd' } },
    create: { schoolId, name: 'EduSupplies Pvt Ltd', email: 'sales@edusupplies.example.com', phone: '+91-9444444444' },
    update: {},
  });
  await prisma.inventoryItem.upsert({
    where: { schoolId_sku: { schoolId, sku: 'NB-A4-001' } },
    create: { schoolId, name: 'A4 Notebooks', sku: 'NB-A4-001', category: 'Stationery', quantity: 500, reorderLevel: 50, unitPrice: 60 },
    update: {},
  });
  if (!(await prisma.expense.findFirst({ where: { schoolId, title: 'Electricity Bill - April' } }))) {
    await prisma.expense.create({
      data: { schoolId, category: 'Utilities', title: 'Electricity Bill - April', amount: 28500, vendor: 'BESCOM', status: 'APPROVED' },
    });
    await prisma.purchaseRecord.create({
      data: { schoolId, supplierId: supplier.id, title: 'A4 Notebooks (500)', amount: 30000, quantity: 500, status: 'RECEIVED' },
    });
  }

  console.log(`Seed complete: school=${school.name}, users=${DEMO_USERS.length}, students=${studentIds.length}, classes=10x2 sections`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
