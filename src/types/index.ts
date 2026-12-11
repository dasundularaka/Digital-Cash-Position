export type FontFamily = 'Helvetica' | 'TimesRoman' | 'Courier';
export type TextAlignment = 'left' | 'center' | 'right';
export type TimeFormat = '24h' | '12h';
export type OTDisplayFormat = 'hhmm' | 'decimal';
export type UserRole = 'super_admin' | 'admin' | 'user';
export type ClaimType = 'OT' | 'OP';
export type FirstDayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type HolidayType = 'poya' | 'bank' | 'mercantile' | 'other' | 'public' | 'special' | (string & {});

export interface CalendarDisplaySettings {
  id: string;
  firstDayOfWeek: FirstDayOfWeek;
  updatedAt?: string;
}

export type HolidayCategoryColorKey =
  | 'purple'
  | 'amber'
  | 'sky'
  | 'rose'
  | 'emerald'
  | 'indigo'
  | 'orange'
  | 'teal'
  | 'pink'
  | 'slate';

export interface HolidayCategory {
  id: string;
  name: string;
  shortName?: string;
  color: HolidayCategoryColorKey | string;
  isDefault?: boolean;
  order?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Holiday {
  id: string; // YYYY-MM-DD or unique id
  date: string; // YYYY-MM-DD
  name: string;
  type: HolidayType;
  description?: string;
  isRecurringYearly?: boolean;
  createdAt: string;
}

export interface LeaveCategory {
  id: string;
  name: string;
  shortName?: string;
  annualLimit: number | null;
  isUnlimited: boolean;
  description?: string;
  order?: number;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface LeaveBalanceItem {
  categoryId: string;
  categoryName: string;
  isUnlimited: boolean;
  totalAllowed: number | null;
  used: number;
  balance: number | null;
  year: number;
  isRoleCustom?: boolean;
}

export interface RoleLeaveOverride {
  annualLimit: number | null;
  isUnlimited: boolean;
}

export interface Branch {
  id: string;
  name: string;
  branchCode: string;
  address?: string;
  telephone?: string;
  email?: string;
  notes?: string;
  mapLink?: string; // Google Maps Location URL / Directions link
  createdAt: string;
  updatedAt?: string;
}

export interface Department {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RoleRate {
  id: string;
  name: string;
  description?: string;
  department?: string; // Assigned department for this role/designation
  claimType?: ClaimType; // Default claim type for this role ('OT' or 'OP')
  hourlyRateWorkingDays: number; // Hourly Rate in Working Days (Rs.)
  daysPaymentNonWorkingDays: number; // Days Payment in Non-Working Days (Rs.)
  hourlyRateNonWorkingDays: number; // Hourly Rate in Non-Working Days (Rs.)
  opRate?: number; // Out of Pocket hourly rate (Rs.) — 1x weekdays, 1.5x weekends & holidays
  specialHourlyRate?: number; // Special assignment hourly rate (Rs.)
  isRatesLocked?: boolean; // When true, OT rates are locked for users with this role in New Claim tab
  isLeaveOverrideEnabled?: boolean; // "Different than Usual" — allows Super Admins to override system leave counts for this role
  leaveOverrides?: Record<string, RoleLeaveOverride>; // Per-leave-category limits keyed by LeaveCategory.id
  createdAt: string;
  updatedAt?: string;
}

export interface UserProfile {
  id: string; // Firebase Auth UID
  email: string;
  name: string;
  callingName?: string; // Preferred short name for dashboard, notifications & automated emails (never printed on OT/OP sheets)
  role: UserRole;
  roleId?: string; // Reference to assigned RoleRate definition
  roleName?: string; // Assigned role title (e.g. Senior Technical Officer)
  claimType: ClaimType; // 'OT' = Overtime, 'OP' = Out of Pocket
  employeeNumber: string; // PF Number (username)
  pfNumber?: string; // Standard PF Number (e.g. PF1001)
  photoURL?: string; // Google Profile Picture or custom avatar URL
  mustChangePassword?: boolean; // When true, prompt user to change password on login
  isFirstLogin?: boolean;
  designation: string;
  branch: string;
  branchCode?: string; // Optional branch code stored with profile
  department: string;
  maxOtHoursPerDay?: number; // e.g. 2.0 means 2 hours maximum per day
  shiftStartTime?: string; // Custom shift start time (e.g. "08:00")
  shiftEndTime?: string; // Custom shift end time (e.g. "16:45")
  hourlyRate?: number; // Default hourly OT rate in Rs. (Working Days)
  daysPay?: number; // Default day's pay in Rs. (Non-Working Days)
  hourlyRateNonWorkingDays?: number; // Default hourly rate in Non-Working Days in Rs.
  totalRemuneration?: number; // Default salary/remuneration in Rs.
  isRatesLocked?: boolean; // When true, OT rates are locked for this user on claims
  defaultWeekdayReason?: string; // Default reason for weekdays (Mon - Fri)
  defaultSaturdayReason?: string; // Default reason for Saturdays
  defaultHolidayReason?: string; // Default reason for other holidays & Sundays
  assignedTemplateIds?: string[]; // Templates assigned by admin; user can only access these
  welcomeEmailDispatched?: boolean;
  welcomeEmailSubject?: string;
  welcomeEmailMessageId?: string | null;
  initialPassword?: string;
  passwordHash?: string;
  passwordMatchesPf?: boolean;
  passwordResetToken?: string;
  passwordResetCode?: string;
  passwordResetExpiresAt?: string;
  passwordResetRequestedAt?: string;
  passwordResetCompletedAt?: string;
  passwordResetAttempts?: number;
  themePreference?: ThemePreferences;
  createdAt: string;
  updatedAt: string;
}

export interface Employee {
  id: string;
  name: string;
  employeeNumber: string; // PF Number
  pfNumber?: string;
  designation: string;
  branch: string;
  branchCode?: string;
  roleId?: string;
  department: string;
  createdAt: string;
  maxOtHoursPerDay?: number;
  shiftStartTime?: string; // Custom shift start time (e.g. "08:00")
  shiftEndTime?: string; // Custom shift end time (e.g. "16:45")
  hourlyRate?: number;
  daysPay?: number;
  hourlyRateNonWorkingDays?: number;
  totalRemuneration?: number;
  isRatesLocked?: boolean;
  claimType?: ClaimType;
  assignedTemplateIds?: string[]; // Templates assigned by admin
  email?: string;
  photoURL?: string;
  role?: UserRole;
  initialPassword?: string;
  passwordHash?: string;
}

export interface OvertimeRow {
  id: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: string; // Mon, Tue, etc.
  startTime: string; // e.g. "08:00"
  endTime: string; // e.g. "18:45"
  breakMinutes: number; // e.g. 0, 30
  isOvernight?: boolean;
  isWeekend?: boolean;
  totalWorkMinutes: number; // difference between start and end
  rawOtMinutes: number; // time worked strictly after 16:45
  totalMinutes: number; // final generated OT: 15-min blocks and capped to user limit
  totalFormatted: string; // e.g. "02:00"
  isCapped?: boolean;
  uncappedMinutes?: number;
  lateDeductionMinutes?: number;
  isLateDisqualified?: boolean;
  lateNote?: string;
  isHoliday?: boolean;
  holidayName?: string;
  holidayMarkedByUser?: boolean;
  holidayUnmarkedByUser?: boolean;
  isLeave?: boolean; // When true, day is marked as Leave (excluded from OT calculations and PDF print)
  leaveType?: string; // e.g. 'Full Day', 'Half Day', 'Annual Leave', 'Casual Leave', 'Medical Leave', 'Short Leave'
  halfDaySession?: 'first' | 'second' | null; // Auto-detected Half Day (01st Session: 08:31-12:30 In or excess Late, 02nd Session: 12:30-15:15 Out or excess Early Dep.)
  halfDayLeaveType?: string; // Leave category selected by user for 0.5 day deduction
  halfDayReason?: 'time' | 'quota_exceeded'; // Whether Half Day was triggered by time window or exceeding monthly Late/Early Dep. limit
  isDaysPayment?: boolean; // true for non-working weekdays, Saturdays, Sundays, Holidays (OT only)
  daysPaymentAmount?: number; // amount paid for this day (OT Day's Pay / legacy OP rows)
  opAmount?: number; // Auto-calculated Out of Pocket amount (Rs.): hours * opRate * (1 or 1.5)
  opMultiplier?: 1 | 1.5; // 1 for working weekdays, 1.5 for weekends & holidays
  opApprovedByManager?: boolean; // Required manager approval tickbox when weekday OP exceeds 02:00 hours (> 120 mins); not needed on weekends/holidays
  reason: string;
  specialAssignmentHours?: string;
  isSpecialAssignment?: boolean; // When ticked, special assigned OT has no limit
  isHolidayOverride?: boolean; // When ticked, user can enter in/out times and claim OT or OP on Sundays/holidays
  nonWorkingDayOtMinutes?: number;
  approvedBy?: string;
  approvedByManager?: boolean; // Required manager approval tickbox for Late (08:16-08:30) or Early Dep. (15:16-16:44)
}

export interface FieldConfig {
  id: string;
  name: string;
  key: string;
  type: 'text' | 'number' | 'date' | 'calculated' | 'signature';
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: FontFamily;
  isBold: boolean;
  alignment: TextAlignment;
  rotation: number;
  charSpacing?: number;
  isVisible: boolean;
  sampleValue?: string;
  color?: string;
}

export interface TableConfig {
  enabled: boolean;
  startY: number;
  rowHeight: number;
  maxRows: number;
  fontSize: number;
  fontFamily: FontFamily;
  isBold: boolean;
  columns: {
    date: { x: number; width: number; align: TextAlignment };
    day: { x: number; width: number; align: TextAlignment };
    reason: { x: number; width: number; align: TextAlignment };
    startTime: { x: number; width: number; align: TextAlignment };
    endTime: { x: number; width: number; align: TextAlignment };
    breakMinutes?: { x: number; width: number; align: TextAlignment };
    totalHours: { x: number; width: number; align: TextAlignment };
    otHoursClaimed?: { x: number; width: number; align: TextAlignment };
    specialHoursClaimed?: { x: number; width: number; align: TextAlignment };
    approvedBy?: { x: number; width: number; align: TextAlignment };
    amountRs?: { x: number; width: number; align: TextAlignment };
    amountCts?: { x: number; width: number; align: TextAlignment };
    approvedByAgm?: { x: number; width: number; align: TextAlignment };
  };
}

export interface TemplateConfig {
  id: string;
  name: string;
  description?: string;
  isDefault?: boolean;
  pageSize: 'A4';
  widthMm: number;
  heightMm: number;
  backgroundImageUrl: string;
  backgroundType: 'image' | 'pdf';
  fields: FieldConfig[];
  tableConfig: TableConfig;
  printerOffsetX: number;
  printerOffsetY: number;
  updatedAt: string;
  createdBy?: string;
  createdByName?: string;
}

export interface ClaimRecord {
  id: string;
  userId: string;
  claimNumber: string;
  employeeId?: string;
  employeeName: string;
  employeeNumber: string;
  designation: string;
  branch: string;
  branchCode?: string;
  department: string;
  claimType: ClaimType;
  month: string;
  year: number;
  claimDate: string;
  rows: OvertimeRow[];
  timesheetSnapshotRows?: OvertimeRow[]; // Retains leave and attended non-claimed days for calendar & leave tracking
  totalMinutes: number;
  totalHoursFormatted: string;
  totalDecimalHours: number;
  otDaysCount: number;
  totalRemuneration?: number; // Total basic remuneration / salary (Rs.)
  hourlyRate?: number; // Hourly OT Rate (Rs.)
  opRate?: number; // Out of Pocket Hourly Rate (Rs.)
  daysPay?: number; // Days Payment of OT / Day's Pay (Rs.)
  hourlyRateNonWorkingDays?: number; // Hourly OT Rate in Non-Working Days (Rs.)
  isRatesUnlocked?: boolean; // When true, user was authorized to manually set rates
  isRatesLocked?: boolean; // When true, rates are locked
  otPaymentDueA?: number; // Overtime Payment Due 'A' (Rs.)
  daysPayCount?: number; // Number of non-working/weekend/holiday days worked
  daysPayTotal?: number; // Total Days Payment (Rs.)
  otPaymentDueB?: number; // Special Assignment Payment 'B' (Rs.)
  opWeekdayMinutes?: number; // Total weekday OP minutes (1x rate)
  opNonWorkingMinutes?: number; // Total weekend/holiday OP minutes (1.5x rate)
  opWeekdayPayment?: number; // Weekday OP payment (Rs.)
  opNonWorkingPayment?: number; // Weekend/holiday OP payment (Rs.)
  totalOtPayment?: number; // Total Payment Due (A + daysPayTotal + B) or Total OP Allowance (Rs.)
  status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'completed';
  templateId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  defaultEmployeeId?: string;
  defaultDepartment: string;
  defaultBranch: string;
  timeFormat: TimeFormat;
  otDisplayFormat: OTDisplayFormat;
  defaultFont: FontFamily;
  pdfFilenamePattern: string;
  globalPrinterOffsetX: number;
  globalPrinterOffsetY: number;
  activeTemplateId: string;
  hasSeenOnboarding: boolean;
  shiftStartTime: string; // "08:00"
  shiftEndTime: string; // "16:45"
  otStepMinutes: number; // 15
  firstDayOfWeek?: FirstDayOfWeek; // 0 (Sunday) through 6 (Saturday)
  defaultWeekdayReason?: string; // Default reason for weekdays (Mon - Fri)
  defaultSaturdayReason?: string; // Default reason for Saturdays
  defaultHolidayReason?: string; // Default reason for other holidays & Sundays
}

// ---------------- Administrative Audit Log ----------------

export interface AuditFieldDiff {
  field: string;
  label: string;
  before: any;
  after: any;
  formattedBefore?: string;
  formattedAfter?: string;
  type?: 'changed' | 'added' | 'removed';
}

export type AuditActionType =
  // User Management
  | 'USER_CREATE'
  | 'USER_UPDATE'
  | 'USER_DELETE'
  | 'USER_LOGIN'
  | 'USER_LOGOUT'
  | 'USER_PASSWORD_RESET_ADMIN'
  | 'USER_PASSWORD_RESET_EMAIL'
  | 'USER_PASSWORD_RECOVERY_REQUEST'
  | 'USER_PASSWORD_CHANGE'
  // Claims
  | 'CLAIM_CREATE'
  | 'CLAIM_UPDATE'
  | 'CLAIM_DELETE'
  | 'CLAIM_BULK_DELETE'
  | 'CLAIM_DUPLICATE'
  | 'CLAIM_EXPORT_PDF'
  | 'CLAIM_DRAFT_SAVE'
  // Roles & Designations
  | 'ROLE_CREATE'
  | 'ROLE_UPDATE'
  | 'ROLE_DELETE'
  | 'ROLE_RATE_LOCK_TOGGLE'
  // Branches
  | 'BRANCH_CREATE'
  | 'BRANCH_UPDATE'
  | 'BRANCH_DELETE'
  // Departments
  | 'DEPARTMENT_CREATE'
  | 'DEPARTMENT_DELETE'
  // Holidays & Calendar
  | 'HOLIDAY_ADD'
  | 'HOLIDAY_UPDATE'
  | 'HOLIDAY_DELETE'
  | 'HOLIDAY_IMPORT'
  | 'HOLIDAY_CATEGORY_CREATE'
  | 'HOLIDAY_CATEGORY_UPDATE'
  | 'HOLIDAY_CATEGORY_DELETE'
  // Leave Categories
  | 'LEAVE_CATEGORY_CREATE'
  | 'LEAVE_CATEGORY_UPDATE'
  | 'LEAVE_CATEGORY_DELETE'
  // Templates
  | 'TEMPLATE_CREATE'
  | 'TEMPLATE_UPDATE'
  | 'TEMPLATE_DELETE'
  | 'TEMPLATE_SET_DEFAULT'
  // Settings & System Data
  | 'SETTINGS_UPDATE'
  | 'CALENDAR_SETTINGS_UPDATE'
  | 'ANIMATION_SETTINGS_UPDATE'
  | 'THEME_SETTINGS_UPDATE'
  | 'ATTENDANCE_POLICY_UPDATE'
  | 'DATA_BACKUP_EXPORT'
  | 'DATA_BACKUP_RESTORE'
  | 'DATA_FACTORY_RESET'
  | 'DATA_PERSONAL_EXPORT'
  | 'GOOGLE_WORKSPACE_CONNECT'
  | 'GOOGLE_WORKSPACE_DISCONNECT'
  | 'EMAIL_DISPATCH'
  | 'CLOUD_FUNCTION_EMAIL_DISPATCH'
  // Notifications
  | 'NOTIFICATION_SEND'
  | 'NOTIFICATION_DELETE'
  // Backward compatibility aliases
  | 'PASSWORD_RESET'
  | 'PASSWORD_CHANGE'
  | 'TEMPLATE_SAVE';

export interface AuditLogEntry {
  id: string;
  action: AuditActionType;
  actionLabel: string;
  timestamp: string; // ISO 8601
  // Performed By User Identifiers
  userId?: string;
  userName: string;
  userPfNumber: string; // e.g. PF123456
  userBranch: string;   // e.g. Head Office
  userDepartment?: string;
  userRole?: UserRole;
  // Target Information
  targetType: 'user' | 'claim' | 'template' | 'holiday' | 'leave' | 'settings' | 'auth' | 'branch' | 'role' | 'department' | 'backup' | 'notification';
  targetId?: string;
  targetDescription: string;
  // Before vs After changes comparison
  diff?: AuditFieldDiff[];
  beforeState?: Record<string, any>;
  afterState?: Record<string, any>;
  // Additional metadata & changed fields
  details?: Record<string, any>;
  ipOrDevice?: string;
}

// ---------------- Notification System ----------------

export type NotificationPriority = 'high' | 'medium' | 'low';
export type NotificationTargetScope = 'all' | 'branch' | 'users';

export interface NotificationReadReceipt {
  userId: string;
  userName?: string;
  userPfNumber?: string;
  userBranch?: string;
  readAt: string; // ISO 8601
}

export interface AppNotification {
  id: string;
  heading: string;
  body: string;
  priority: NotificationPriority;
  imageUrl?: string;
  targetScope: NotificationTargetScope;
  targetLabel: string;
  targetBranch?: string;
  targetBranchCode?: string;
  targetUserIds: string[];
  recipientCount?: number;
  sendViaApp: boolean;
  sendViaEmail: boolean;
  emailDispatchStatus?: 'not_requested' | 'sent' | 'partial' | 'failed';
  emailDispatchedCount?: number;
  senderId: string;
  senderName: string;
  senderEmail?: string;
  senderRole: UserRole;
  senderBranch: string;
  readBy: string[];
  readReceipts?: Record<string, NotificationReadReceipt>;
  createdAt: string;
}

// ---------------- Screen Ambient & Festive Animations ----------------

export type SnowStyle = 'snowflake' | 'soft' | 'crystal' | 'mixed';
export type FireworksStyle = 'chrysanthemum' | 'willow' | 'ring' | 'starburst';
export type LampStyle = 'pahana' | 'lantern' | 'diya' | 'beacon';

export interface SnowAnimationConfig {
  enabled: boolean;
  speed: number;
  size: number;
  style: SnowStyle;
  transparency: number;
  intervalSeconds: number;
}

export interface FireworksAnimationConfig {
  enabled: boolean;
  speed: number;
  size: number;
  style: FireworksStyle;
  transparency: number;
  color: string;
  intervalSeconds: number;
}

export interface LampAnimationConfig {
  enabled: boolean;
  brightness: number;
  size: number;
  style: LampStyle;
  transparency: number;
  color: string;
  intervalSeconds: number;
}

export interface ScreenAnimationSettings {
  id: 'animationSettings';
  snow: SnowAnimationConfig;
  fireworks: FireworksAnimationConfig;
  lamp: LampAnimationConfig;
  updatedAt: string;
  updatedBy?: string;
}

// ---------------- Theme & Accessibility Preferences ----------------

export type ThemeMode = 'system' | 'light' | 'dark' | 'high-contrast';
export type HighContrastVariant = 'hc-dark' | 'hc-light' | 'hc-amber';
export type HighContrastBorderStrength = 'standard' | 'strong';
export type HighContrastFocusRing = 'standard' | 'thick';

export interface ThemePreferences {
  mode: ThemeMode;
  highContrastVariant: HighContrastVariant;
  highContrastAccent: string;
  borderStrength: HighContrastBorderStrength;
  focusRingStyle: HighContrastFocusRing;
  reduceTransparency: boolean;
  underlineLinks: boolean;
  updatedAt?: string;
}

// ---------------- Attendance Policy & Monthly Quotas ----------------

export interface AttendancePolicySettings {
  id: 'attendancePolicy';
  /** Maximum combined count of Late Attendance + Early Departure occurrences per calendar month (not each). Default: 3 */
  monthlyLateEarlyMaxTotal: number;
  /** Optional Super Admin toggle to allow unlimited Late / Early Departure occurrences per month */
  isUnlimited: boolean;
  updatedAt: string;
  updatedBy?: string;
}


