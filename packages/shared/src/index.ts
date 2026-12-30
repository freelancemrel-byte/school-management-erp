export const ROLES = ["SUPER_ADMIN","PRINCIPAL","VICE_PRINCIPAL","SCHOOL_ADMIN","ACCOUNTANT","TEACHER","HR_MANAGER","LIBRARIAN","TRANSPORT_MANAGER","RECEPTIONIST","STUDENT","PARENT"] as const;
export type Role = (typeof ROLES)[number];
export interface AuthUser { id:string; email:string; firstName:string; lastName:string; role:Role; permissions:string[]; schoolId:string|null; mustChangePassword:boolean }
export interface Paginated<T> { data:T[]; total:number; page:number; pageSize:number; totalPages:number }
export const ATTENDANCE_STATUSES = ["PRESENT","ABSENT","LATE","LEAVE","HALF_DAY"] as const;
export const INVOICE_STATUSES = ["DRAFT","ISSUED","PARTIALLY_PAID","PAID","OVERDUE","CANCELLED"] as const;
export const PAYMENT_METHODS = ["CASH","BANK_TRANSFER","UPI","CARD","CHEQUE","ONLINE"] as const;
export function formatMoney(amount:number|string, currency="INR"):string{ const n=typeof amount==="string"?parseFloat(amount):amount; return new Intl.NumberFormat("en-IN",{style:"currency",currency}).format(isNaN(n)?0:n); }
