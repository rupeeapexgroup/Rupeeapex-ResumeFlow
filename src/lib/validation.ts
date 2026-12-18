import { z } from 'zod';
import { APPLICATION_STATUS_VALUES } from '@/types';
import { PREFERRED_JOB_ROLES } from './constants';

export const AADHAAR_ERROR_MESSAGE = 'Please enter a valid Aadhaar number.';
export const PAN_ERROR_MESSAGE = 'Please enter a valid PAN number.';

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verifyVerhoeffChecksum(value: string): boolean {
  if (!/^\d+$/.test(value)) return false;
  let c = 0;
  for (let i = 0; i < value.length; i++) {
    const digit = Number(value[value.length - 1 - i]);
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][digit]];
  }
  return c === 0;
}

export function isValidAadhaar(value: string): boolean {
  if (!/^[2-9]\d{11}$/.test(value)) return false;
  if (/^(\d)\1{11}$/.test(value)) return false;
  return verifyVerhoeffChecksum(value);
}

export function isValidPan(value: string): boolean {
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value.toUpperCase());
}

export function calculateExactAge(dobString?: string): number {
  if (!dobString) return 0;
  const birthDate = new Date(dobString);
  if (isNaN(birthDate.getTime())) return 0;

  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

export const loginSchema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters').trim(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const signupSchema = z
  .object({
    username: z
      .string()
      .min(3, 'Username must be at least 3 characters')
      .max(30, 'Username must not exceed 30 characters')
      .regex(/^[a-zA-Z0-9_.-]+$/, 'Username can only contain letters, numbers, dots, hyphens, and underscores')
      .trim(),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    confirmPassword: z.string().min(6, 'Confirm password must be at least 6 characters'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const statusUpdateSchema = z.object({
  applicationStatus: z.enum(APPLICATION_STATUS_VALUES),
  statusNotes: z.string().max(1000).optional(),
});

export const addressSchema = z.object({
  doorNoStreet: z.string().min(1, 'Door Number / Street is required').trim(),
  villageOrArea: z.string().min(1, 'Village / Area is required').trim(),
  taluk: z.string().min(1, 'Taluk is required').trim(),
  district: z.string().min(1, 'District is required').trim(),
  state: z.string().min(1, 'State is required').trim(),
  pincode: z.string().regex(/^\d{6}$/, 'Enter a valid 6-digit PIN Code').trim(),
});

const optionalAmountSchema = z.preprocess(
  (value) => value === '' || value === undefined || value === null ? undefined : value,
  z.coerce.number().min(0).optional()
);

const previousExperienceSchema = z.object({
  company: z.string().optional().or(z.literal('')),
  designation: z.string().optional().or(z.literal('')),
  yearsOfExperience: optionalAmountSchema,
  previousCtcAmount: optionalAmountSchema,
  previousCtcFrequency: z.enum(['Monthly', 'Yearly']).optional(),
});

export const candidateApplicationSchema = z
  .object({
    personalDetails: z.object({
      fullName: z.string().min(2, 'Candidate Name is required (min 2 characters)').trim(),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid Date of Birth is required'),
      age: z.coerce.number().min(18, 'Minimum age is 18 years').max(35, 'The maximum age limit for this application is 35 years.  Contact: hr@rupeeapexGroup.com || +91 8925866326'),
      gender: z.enum(['Male', 'Female'], { required_error: 'Please select gender' }),
      bloodGroup: z.string().optional().or(z.literal('')),
      maritalStatus: z.enum(['Single', 'Unmarried', 'Married', 'Divorced', 'Widowed'], { required_error: 'Please select marital status' }),
      marriageDate: z.string().optional().or(z.literal('')),
      fathersName: z.string().min(2, "Father's Name is required").trim(),
      mothersName: z.string().min(2, "Mother's Name is required").trim(),
      spouseName: z.string().optional().or(z.literal('')),
      mobileNumber: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian Mobile Number').trim(),
      alternativeMobileNumber: z.string().regex(/^[6-9]\d{9}$/, 'Enter valid 10-digit Alternative Mobile').optional().or(z.literal('')),
      email: z.string().email('Enter a valid Email Address').trim().toLowerCase(),
      aadhaarNumber: z
        .string()
        .refine((val) => isValidAadhaar(val), { message: AADHAAR_ERROR_MESSAGE }),
      panNumber: z
        .string()
        .transform((val) => val.toUpperCase())
        .refine((val) => val === '' || isValidPan(val), { message: PAN_ERROR_MESSAGE })
        .optional()
        .or(z.literal('')),
      drivingLicenseNumber: z.string().trim().toUpperCase().optional().or(z.literal('')),
      bankAccountNumber: z.string().trim().optional().or(z.literal('')),
      ifscCode: z.string().trim().toUpperCase().optional().or(z.literal('')),
      bankBranchName: z.string().trim().optional().or(z.literal('')),
    }),
    familyDetails: z.object({
      fathersOccupation: z.string().optional().or(z.literal('')),
      fathersMobile: z.string().regex(/^[0-9]{10}$/, 'Enter valid 10-digit mobile number').optional().or(z.literal('')),
      mothersOccupation: z.string().optional().or(z.literal('')),
      mothersMobile: z.string().regex(/^[0-9]{10}$/, 'Enter valid 10-digit mobile number').optional().or(z.literal('')),
      spouseOccupation: z.string().optional().or(z.literal('')),
      spouseMobile: z.string().regex(/^[0-9]{10}$/, 'Enter valid 10-digit mobile number for Spouse').optional().or(z.literal('')),
      spouseName: z.string().optional().or(z.literal('')),
      marriageDate: z.string().optional().or(z.literal('')),
      numberOfChildren: z.coerce.number().min(0).optional().default(0),
    }).default({}),
    addressDetails: z.object({
      permanentAddress: addressSchema,
      temporaryAddress: addressSchema,
      sameAsPermanent: z.boolean().default(false),
    }),
    educationDetails: z.object({
      highestQualification: z.string().min(2, 'Highest Educational Qualification is required').trim(),
      educationDetails: z.string().optional().or(z.literal('')),
      institutionName: z.string().min(2, 'Institution Name is required').trim(),
      passingYear: z.string().regex(/^(19|20)\d{2}$/, 'Enter a valid Year of Passing (e.g. 2022)').trim(),
      additionalQualification: z.string().optional().or(z.literal('')),
      percentageOrGrade: z.string().optional().or(z.literal('')),
    }),
    employmentDetails: z.object({
      hasPreviousExperience: z.boolean().default(false),
      experiences: z.array(previousExperienceSchema).optional(),
      expectedCtcAmount: optionalAmountSchema,
      expectedCtcFrequency: z.enum(['Monthly', 'Yearly']).optional(),
      previousCompany: z.string().optional().or(z.literal('')),
      previousDesignation: z.string().optional().or(z.literal('')),
      yearsOfExperience: z.coerce.number().min(0).optional().default(0),
      previousCompany2: z.string().optional().or(z.literal('')),
      previousDesignation2: z.string().optional().or(z.literal('')),
      yearsOfExperience2: z.coerce.number().min(0).optional().default(0),
      previousCompany3: z.string().optional().or(z.literal('')),
      previousDesignation3: z.string().optional().or(z.literal('')),
      yearsOfExperience3: z.coerce.number().min(0).optional().default(0),
      previousOccupation: z.string().optional().or(z.literal('')),
      previousCompanyName: z.string().optional().or(z.literal('')),
      experienceDurationYears: z.coerce.number().min(0).optional().default(0),
      experienceDurationMonths: z.coerce.number().min(0).max(11).optional().default(0),
      lastDrawnSalary: z.string().optional().or(z.literal('')),
      reasonForLeaving: z.string().optional().or(z.literal('')),
      previouslyWorkedHere: z.boolean().default(false),
      previousEmployeeId: z.string().optional().or(z.literal('')),
      previousBranch: z.string().optional().or(z.literal('')),
      relievingYear: z.string().optional().or(z.literal('')),
      joinDesignation: z.string().optional().or(z.literal('')),
      relievingDesignation: z.string().optional().or(z.literal('')),
      dateOfRelieving: z.string().optional().or(z.literal('')),
      reasonForRelieving: z.string().optional().or(z.literal('')),
    }).default({ hasPreviousExperience: false }),
    preferredJobRole: z.enum(
      ['GOLD', 'NIDHI', 'MFI', 'CHIT', 'INSURANCE', 'OTHER'],
      { required_error: 'Please select your PREFERRED JOB ROLE' }
    ),
    preferredJobRoleOther: z.string().optional().or(z.literal('')),
    preferredJobLocation: z.string().optional().or(z.literal('')),
    referenceDetails: z.object({
      referralSource: z.enum(['Walk-in Direct', 'Friend', 'Reference', 'Advertisement', 'Other'], {
        required_error: 'Please specify how you came to know about this job',
      }),
      referrerName: z.string().optional().or(z.literal('')),
      referrerContact: z.string().optional().or(z.literal('')),
      additionalRemarks: z.string().optional().or(z.literal('')),
    }),
    declarationAccepted: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the candidate declaration to submit your application' }),
    }),
  })
  .superRefine((data, ctx) => {
    // Exact Age Validation (Must be <= 35 years calculated with year, month, and day)
    if (data.personalDetails?.dateOfBirth) {
      const exactAge = calculateExactAge(data.personalDetails.dateOfBirth);
      if (exactAge < 18) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Minimum age is 18 years',
          path: ['personalDetails', 'dateOfBirth'],
        });
      } else if (exactAge > 35) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'The maximum age limit for this application is 35 years.  Contact: hr@rupeeapexGroup.com || +91 8925866326',
          path: ['personalDetails', 'dateOfBirth'],
        });
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'The maximum age limit for this application is 35 years.  Contact: hr@rupeeapexGroup.com || +91 8925866326',
          path: ['personalDetails', 'age'],
        });
      }
    }

    // Marriage Date Validation (Mandatory only if Married)
    if (data.personalDetails?.maritalStatus === 'Married') {
      if (!data.personalDetails.marriageDate || !data.personalDetails.marriageDate.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Marriage Date is mandatory.',
          path: ['personalDetails', 'marriageDate'],
        });
      }
    }

    // Spouse Mobile Validation (Optional, but if entered must be 10 digits)
    if (data.familyDetails?.spouseMobile && data.familyDetails.spouseMobile.trim()) {
      if (!/^[0-9]{10}$/.test(data.familyDetails.spouseMobile.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter valid 10-digit mobile number for Spouse.',
          path: ['familyDetails', 'spouseMobile'],
        });
      }
    }

    if (data.personalDetails?.ifscCode && data.personalDetails.ifscCode.trim()) {
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(data.personalDetails.ifscCode.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter a valid 11-character IFSC Code (e.g. SBIN0001234)',
          path: ['personalDetails', 'ifscCode'],
        });
      }
    }

    if (data.preferredJobRole === 'OTHER') {
      if (!data.preferredJobRoleOther || data.preferredJobRoleOther.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please specify your preferred job role',
          path: ['preferredJobRoleOther'],
        });
      }
    }

    if (data.referenceDetails?.referralSource === 'Reference') {
      if (!data.referenceDetails.referrerName || !data.referenceDetails.referrerName.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Reference Name is mandatory.',
          path: ['referenceDetails', 'referrerName'],
        });
      }
    }

    if (data.employmentDetails?.previouslyWorkedHere) {
      if (!data.employmentDetails.joinDesignation || !data.employmentDetails.joinDesignation.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Joining Designation at Rupeeapex is required',
          path: ['employmentDetails', 'joinDesignation'],
        });
      }
      if (!data.employmentDetails.relievingDesignation || !data.employmentDetails.relievingDesignation.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Relieving Designation at Rupeeapex is required',
          path: ['employmentDetails', 'relievingDesignation'],
        });
      }
      if (!data.employmentDetails.reasonForRelieving || !data.employmentDetails.reasonForRelieving.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Reason for Relieving from Rupeeapex is required',
          path: ['employmentDetails', 'reasonForRelieving'],
        });
      }
    }

    if (data.employmentDetails?.hasPreviousExperience) {
      const firstExperience = data.employmentDetails.experiences?.[0];
      const company = firstExperience?.company ?? data.employmentDetails.previousCompany;
      const designation = firstExperience?.designation ?? data.employmentDetails.previousDesignation;
      const years = firstExperience?.yearsOfExperience ?? data.employmentDetails.yearsOfExperience;

      if (!company?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Previous Company (Experience 1) is mandatory.',
          path: ['employmentDetails', 'experiences', 0, 'company'],
        });
      }
      if (!designation?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Previous Designation (Experience 1) is mandatory.',
          path: ['employmentDetails', 'experiences', 0, 'designation'],
        });
      }
      if (years === undefined || years <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Years of Experience (Experience 1) is mandatory.',
          path: ['employmentDetails', 'experiences', 0, 'yearsOfExperience'],
        });
      }
    }
  });

export type CandidateApplicationInput = z.infer<typeof candidateApplicationSchema>;
