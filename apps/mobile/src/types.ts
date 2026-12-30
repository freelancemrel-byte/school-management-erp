export type Role =
  | 'SUPER_ADMIN' | 'PRINCIPAL' | 'VICE_PRINCIPAL' | 'SCHOOL_ADMIN' | 'ACCOUNTANT'
  | 'TEACHER' | 'HR_MANAGER' | 'LIBRARIAN' | 'TRANSPORT_MANAGER' | 'RECEPTIONIST'
  | 'STUDENT' | 'PARENT';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role | string;
  permissions: string[];
  schoolId?: string | null;
  mustChangePassword?: boolean;
}

export interface LoginResponse { user: User; accessToken: string; }

/** Paginated list envelope from the API contract. */
export interface Page<T> { data: T[]; total: number; page: number; pageSize: number; totalPages: number; }

/**
 * Records below are intentionally loose: /me/* payloads are scoped views whose
 * exact field set is owned by the API. Every field is optional and screens
 * render fallbacks, so an added/renamed field degrades gracefully.
 */
export interface Child {
  id: string; // student id
  studentId?: string;
  firstName?: string; lastName?: string; name?: string;
  admissionNumber?: string; rollNumber?: string | number;
  className?: string; sectionName?: string;
  class?: { name?: string } | string;
  section?: { name?: string } | string;
  [key: string]: unknown;
}

export interface AttendanceRecord {
  id?: string; date?: string; status?: string; remarks?: string;
  subject?: string | { name?: string };
  [key: string]: unknown;
}

export interface TimetableEntry {
  id?: string; dayOfWeek?: string | number; day?: string;
  startTime?: string; endTime?: string; period?: string | number;
  subject?: string | { name?: string }; subjectName?: string;
  teacher?: string | { firstName?: string; lastName?: string; name?: string };
  teacherName?: string; room?: string;
  [key: string]: unknown;
}

export interface HomeworkItem {
  id?: string; title?: string; description?: string; dueDate?: string;
  subject?: string | { name?: string }; subjectName?: string;
  status?: string; type?: string; // HOMEWORK | ASSIGNMENT
  maxMarks?: number;
  [key: string]: unknown;
}

export interface ResultItem {
  id?: string; subject?: string | { name?: string }; subjectName?: string;
  marksObtained?: number; maxMarks?: number; totalMarks?: number;
  grade?: string; percentage?: number; remarks?: string;
  examination?: string | { name?: string }; examinationName?: string;
  [key: string]: unknown;
}

export interface FeeInvoice {
  id?: string; invoiceNumber?: string; number?: string;
  amount?: number; totalAmount?: number; paidAmount?: number; balance?: number; dueAmount?: number;
  status?: string; dueDate?: string; issuedAt?: string; createdAt?: string;
  items?: Array<{ id?: string; name?: string; description?: string; amount?: number }>;
  payments?: FeeReceipt[];
  [key: string]: unknown;
}

export interface FeeReceipt {
  id?: string; receiptNumber?: string; reference?: string;
  amount?: number; method?: string; status?: string;
  paidAt?: string; createdAt?: string; invoiceId?: string;
  [key: string]: unknown;
}

export interface FeesPayload {
  invoices?: FeeInvoice[]; receipts?: FeeReceipt[]; payments?: FeeReceipt[];
  totalDue?: number; totalPaid?: number; balance?: number; currency?: string;
  [key: string]: unknown;
}

export interface AppNotification {
  id?: string; title?: string; body?: string; message?: string;
  type?: string; isRead?: boolean; readAt?: string | null; createdAt?: string;
  [key: string]: unknown;
}

export interface Announcement {
  id?: string; title?: string; body?: string; content?: string; message?: string;
  audience?: string; publishedAt?: string; createdAt?: string;
  [key: string]: unknown;
}
