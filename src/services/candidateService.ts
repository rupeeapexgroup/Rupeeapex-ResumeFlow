import { createHash } from 'crypto';
import { connectToDatabase } from '@/lib/mongodb';
import { Candidate, ICandidate } from '@/models/Candidate';
import { getNextApplicationId } from '@/models/Counter';
import {
  deleteCandidatePhotograph,
  deleteCandidateResume,
  saveCandidatePhotograph,
  saveCandidateResume,
} from '@/lib/storage';
import { CandidateApplicationInput } from '@/lib/validation';
import { maskAadhaar, maskPan } from '@/lib/formatters';
import {
  APPLICATION_STATUS_VALUES,
  DashboardStats,
  PreferredJobRole,
  ApplicationStatus,
  CandidateRecord,
} from '@/types';
import { DUPLICATE_APPLICATION_CODE, DUPLICATE_APPLICATION_MESSAGE } from '@/lib/constants';

let dailySubmissionIndexPromise: Promise<string> | null = null;

export class DuplicateApplicationError extends Error {
  readonly code = DUPLICATE_APPLICATION_CODE;

  constructor() {
    super(DUPLICATE_APPLICATION_MESSAGE);
    this.name = 'DuplicateApplicationError';
  }
}

export function getIstCalendarDayWindow(date: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value || '';
  const dateKey = `${part('year')}-${part('month')}-${part('day')}`;
  const start = new Date(`${dateKey}T00:00:00+05:30`);

  return {
    dateKey,
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
}

function normalizeCandidateEmail(value?: string): string {
  return (value || '').trim().toLowerCase();
}

function normalizeCandidateMobile(value?: string): string {
  let digits = (value || '').replace(/\D/g, '');
  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.startsWith('91') && digits.length > 10) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

function normalizeCandidateName(value?: string): string {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeDateOfBirth(value?: string): string {
  const normalized = (value || '').trim();
  const isoDate = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) return `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}`;

  const indianDate = normalized.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (indianDate) {
    return `${indianDate[3]}-${indianDate[2].padStart(2, '0')}-${indianDate[1].padStart(2, '0')}`;
  }

  const parsedDate = new Date(normalized);
  return Number.isNaN(parsedDate.getTime())
    ? normalized
    : parsedDate.toISOString().slice(0, 10);
}

function getCandidateIdentitySignatures(personalDetails: {
  fullName?: string;
  email?: string;
  mobileNumber?: string;
  aadhaarNumber?: string;
  panNumber?: string;
  dateOfBirth?: string;
}): string[] {
  const name = normalizeCandidateName(personalDetails.fullName);
  const email = normalizeCandidateEmail(personalDetails.email);
  const mobile = normalizeCandidateMobile(personalDetails.mobileNumber);
  const aadhaar = (personalDetails.aadhaarNumber || '').replace(/\D/g, '');
  const pan = (personalDetails.panNumber || '').replace(/\s/g, '').toUpperCase();
  const dateOfBirth = normalizeDateOfBirth(personalDetails.dateOfBirth);
  const signatures: string[] = [];

  if (aadhaar) signatures.push(`aadhaar:${aadhaar}`);
  if (pan) signatures.push(`pan:${pan}`);
  if (email && mobile && dateOfBirth) {
    signatures.push(`contact:${JSON.stringify([email, mobile, dateOfBirth])}`);
  }
  if (name && mobile && dateOfBirth) {
    signatures.push(`name-contact:${JSON.stringify([name, email, mobile, dateOfBirth])}`);
  }

  return signatures;
}

function getDailySubmissionKeys(identitySignatures: string[], dateKey: string): string[] {
  return identitySignatures.map((signature) =>
    `${dateKey}:${createHash('sha256').update(signature).digest('hex')}`
  );
}

async function ensureDailySubmissionIndex(): Promise<void> {
  if (!dailySubmissionIndexPromise) {
    dailySubmissionIndexPromise = Candidate.collection.createIndex(
      { dailySubmissionKeys: 1 },
      { unique: true, sparse: true }
    );
  }

  try {
    await dailySubmissionIndexPromise;
  } catch (error) {
    dailySubmissionIndexPromise = null;
    throw error;
  }
}

function isDailySubmissionDuplicateError(error: any): boolean {
  return error?.code === 11000 && (
    error?.keyPattern?.dailySubmissionKeys === 1 ||
    String(error?.message || '').includes('dailySubmissionKeys')
  );
}

export interface CandidateFilterParams {
  search?: string;
  role?: string;
  status?: string;
  education?: string;
  experience?: string; // 'ALL' | 'experienced' | 'fresher'
  applicantType?: string; // 'ALL' | 'NEW' | 'EX_EMPLOYEE' | 'REPEAT'
  ageRange?: string; // 'ALL' | 'under-21' | '21-25' | '26-30' | '31-35' | '36+'
  gender?: string; // 'ALL' | 'Male' | 'Female'
  dateRange?: string; // 'today' | '7days' | '30days' | 'custom'
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export async function submitApplication(
  data: CandidateApplicationInput,
  photoBuffer: Buffer,
  photoOriginalName: string,
  resumeBuffer?: Buffer,
  resumeOriginalName?: string
): Promise<{ applicationId: string; candidateId: string }> {
  const submittedAt = new Date();
  const dayWindow = getIstCalendarDayWindow(submittedAt);
  const identitySignatures = getCandidateIdentitySignatures(data.personalDetails);
  if (identitySignatures.length === 0) {
    throw new Error('Candidate identity details are required to submit an application');
  }

  await connectToDatabase();
  await ensureDailySubmissionIndex();

  const todayCandidates = await Candidate.find({
    submittedAt: { $gte: dayWindow.start, $lt: dayWindow.end },
  })
    .select(
      'personalDetails.fullName personalDetails.email personalDetails.mobileNumber personalDetails.aadhaarNumber personalDetails.panNumber personalDetails.dateOfBirth'
    )
    .lean();
  const submittedSignatures = new Set(identitySignatures);
  const isDuplicate = todayCandidates.some((candidate) =>
    getCandidateIdentitySignatures(candidate.personalDetails || {}).some((signature) =>
      submittedSignatures.has(signature)
    )
  );
  if (isDuplicate) throw new DuplicateApplicationError();

  const dailySubmissionKeys = getDailySubmissionKeys(identitySignatures, dayWindow.dateKey);

  // 1. Save photo to private storage
  const { storageKey, mimeType } = await saveCandidatePhotograph(photoBuffer, photoOriginalName);

  // 1b. Save resume to private storage if provided
  let resumeStorageKey: string | undefined;
  let resumeFileName: string | undefined;
  let resumeMimeType: string | undefined;
  let resumeFileSize: number | undefined;

  if (resumeBuffer && resumeOriginalName) {
    const savedResume = await saveCandidateResume(resumeBuffer, resumeOriginalName);
    resumeStorageKey = savedResume.storageKey;
    resumeFileName = savedResume.fileName;
    resumeMimeType = savedResume.mimeType;
    resumeFileSize = savedResume.size;
  }

  // 2. Generate unique atomic Application ID
  const applicationId = await getNextApplicationId();

  // 3. Normalize address if "sameAsPermanent" is selected
  const temporaryAddress = data.addressDetails.sameAsPermanent
    ? { ...data.addressDetails.permanentAddress }
    : data.addressDetails.temporaryAddress;

  // 4. Automated background check for previous applications by PAN or Aadhaar
  const pan = (data.personalDetails.panNumber || '').toUpperCase().trim();
  const aadhaar = (data.personalDetails.aadhaarNumber || '').trim();

  const matchConditions: any[] = [{ 'personalDetails.aadhaarNumber': aadhaar }];
  if (pan) {
    matchConditions.push({ 'personalDetails.panNumber': pan });
  }

  const previousApplications = await Candidate.find({
    $or: matchConditions,
  }).sort({ submittedAt: -1 }).lean();

  const hadPreviousEmployment = previousApplications.some(
    (app) => app.applicationStatus === 'SELECTED'
  );

  const isExEmployee = Boolean(
    data.employmentDetails?.previouslyWorkedHere || hadPreviousEmployment
  );

  const isRepeatApplicant = previousApplications.length > 0;
  const previousApplicationId = previousApplications.length > 0 ? previousApplications[0].applicationId : undefined;
  const previousApplicationsCount = previousApplications.length;

  // Clean conditional married data
  const isMarried = data.personalDetails.maritalStatus === 'Married';
  const marriageDate = isMarried ? (data.personalDetails.marriageDate || '').trim() : '';
  const spouseName = isMarried ? (data.personalDetails.spouseName || '').trim() : '';
  const spouseOccupation = isMarried ? (data.familyDetails?.spouseOccupation || '').trim() : '';
  const spouseMobile = isMarried ? (data.familyDetails?.spouseMobile || '').trim() : '';
  const hasPreviousExperience = data.employmentDetails.hasPreviousExperience;
  const submittedExperiences = hasPreviousExperience
    ? (data.employmentDetails.experiences?.length
      ? data.employmentDetails.experiences
      : [
          {
            company: data.employmentDetails.previousCompany || '',
            designation: data.employmentDetails.previousDesignation || '',
            yearsOfExperience: data.employmentDetails.yearsOfExperience || undefined,
            previousCtcAmount: undefined,
            previousCtcFrequency: undefined,
          },
          {
            company: data.employmentDetails.previousCompany2 || '',
            designation: data.employmentDetails.previousDesignation2 || '',
            yearsOfExperience: data.employmentDetails.yearsOfExperience2 || undefined,
            previousCtcAmount: undefined,
            previousCtcFrequency: undefined,
          },
          {
            company: data.employmentDetails.previousCompany3 || '',
            designation: data.employmentDetails.previousDesignation3 || '',
            yearsOfExperience: data.employmentDetails.yearsOfExperience3 || undefined,
            previousCtcAmount: undefined,
            previousCtcFrequency: undefined,
          },
        ]
    ).filter((experience) =>
      Boolean(
        (experience.company || '').trim() ||
        (experience.designation || '').trim() ||
        experience.yearsOfExperience !== undefined ||
        experience.previousCtcAmount !== undefined
      )
    ).map((experience) => ({
      company: (experience.company || '').trim(),
      designation: (experience.designation || '').trim(),
      yearsOfExperience: experience.yearsOfExperience,
      previousCtcAmount: experience.previousCtcAmount,
      previousCtcFrequency: experience.previousCtcAmount !== undefined
        ? experience.previousCtcFrequency
        : undefined,
    }))
    : [];
  const latestExperience = submittedExperiences[0];
  const expectedCtcAmount = hasPreviousExperience
    ? data.employmentDetails.expectedCtcAmount
    : undefined;

  // 5. Save Candidate record in MongoDB
  let candidate: ICandidate;
  try {
    candidate = await Candidate.create({
      applicationId,
      dailySubmissionKeys,
      personalDetails: {
        ...data.personalDetails,
        marriageDate,
        spouseName,
        panNumber: data.personalDetails.panNumber ? data.personalDetails.panNumber.toUpperCase().trim() : '',
        drivingLicenseNumber: data.personalDetails.drivingLicenseNumber ? data.personalDetails.drivingLicenseNumber.toUpperCase().trim() : '',
        bloodGroup: data.personalDetails.bloodGroup || '',
        bankAccountNumber: data.personalDetails.bankAccountNumber ? data.personalDetails.bankAccountNumber.trim() : '',
        ifscCode: data.personalDetails.ifscCode ? data.personalDetails.ifscCode.toUpperCase().trim() : '',
        bankBranchName: data.personalDetails.bankBranchName ? data.personalDetails.bankBranchName.trim() : '',
      },
      familyDetails: {
        ...data.familyDetails,
        spouseOccupation,
        spouseMobile,
        spouseName,
        marriageDate,
      },
      contactDetails: {
        mobileNumber: data.personalDetails.mobileNumber,
        alternativeMobileNumber: data.personalDetails.alternativeMobileNumber,
        email: data.personalDetails.email,
      },
      addressDetails: {
        permanentAddress: data.addressDetails.permanentAddress,
        temporaryAddress,
        sameAsPermanent: data.addressDetails.sameAsPermanent,
      },
      educationDetails: data.educationDetails,
      employmentDetails: {
        ...data.employmentDetails,
        hasPreviousExperience,
        experiences: submittedExperiences,
        expectedCtcAmount,
        expectedCtcFrequency: expectedCtcAmount !== undefined
          ? data.employmentDetails.expectedCtcFrequency
          : undefined,
        previousCompany: latestExperience?.company || '',
        previousDesignation: latestExperience?.designation || '',
        yearsOfExperience: latestExperience?.yearsOfExperience || 0,
        previousCompany2: submittedExperiences[1]?.company || '',
        previousDesignation2: submittedExperiences[1]?.designation || '',
        yearsOfExperience2: submittedExperiences[1]?.yearsOfExperience || 0,
        previousCompany3: submittedExperiences[2]?.company || '',
        previousDesignation3: submittedExperiences[2]?.designation || '',
        yearsOfExperience3: submittedExperiences[2]?.yearsOfExperience || 0,
        ...(hasPreviousExperience ? {} : {
          previousCompanyName: undefined,
          previousOccupation: undefined,
          experienceDurationYears: undefined,
          experienceDurationMonths: undefined,
          lastDrawnSalary: undefined,
          reasonForLeaving: undefined,
        }),
      },
      preferredJobRole: data.preferredJobRole,
      preferredJobRoleOther: data.preferredJobRole === 'OTHER' ? data.preferredJobRoleOther : undefined,
      preferredJobLocation: data.preferredJobLocation?.trim() || '',
      referenceDetails: data.referenceDetails,
      photographStorageKey: storageKey,
      photographFileName: photoOriginalName,
      photographMimeType: mimeType,
      resumeStorageKey,
      resumeFileName,
      resumeMimeType,
      resumeFileSize,
      applicationStatus: 'NEW',
      isExEmployee,
      isRepeatApplicant,
      previousApplicationId,
      previousApplicationsCount,
      submittedAt,
    });
  } catch (error) {
    if (!isDailySubmissionDuplicateError(error)) throw error;

    await Promise.all([
      deleteCandidatePhotograph(storageKey),
      resumeStorageKey ? deleteCandidateResume(resumeStorageKey) : Promise.resolve(true),
    ]);
    throw new DuplicateApplicationError();
  }

  return {
    applicationId: candidate.applicationId,
    candidateId: candidate._id.toString(),
  };
}

export async function getCandidates(params: CandidateFilterParams, includeDeleted = false) {
  await connectToDatabase();

  const query: any = { isDeleted: includeDeleted ? true : { $ne: true } };

  // Search filter (Application ID, Candidate Name, Mobile Number, Aadhaar, PAN)
  if (params.search && params.search.trim()) {
    const term = params.search.trim();
    const regex = new RegExp(term, 'i');
    query.$or = [
      { applicationId: regex },
      { 'personalDetails.fullName': regex },
      { 'personalDetails.mobileNumber': regex },
      { 'personalDetails.email': regex },
      { 'personalDetails.aadhaarNumber': regex },
      { 'personalDetails.panNumber': regex },
      { 'personalDetails.drivingLicenseNumber': regex },
      { 'contactDetails.mobileNumber': regex },
    ];
  }

  // Role filter
  if (params.role && params.role !== 'ALL') {
    query.preferredJobRole = params.role;
  }

  // Status filter
  if (params.status && params.status !== 'ALL') {
    query.applicationStatus = params.status;
  }

  // Education filter
  if (params.education && params.education !== 'ALL') {
    query['educationDetails.highestQualification'] = new RegExp(params.education.trim(), 'i');
  }

  // Applicant type filter
  if (params.applicantType && params.applicantType !== 'ALL') {
    if (params.applicantType === 'EX_EMPLOYEE') {
      query.isExEmployee = true;
    } else if (params.applicantType === 'REPEAT') {
      query.isRepeatApplicant = true;
      query.isExEmployee = { $ne: true };
    } else if (params.applicantType === 'NEW') {
      query.isRepeatApplicant = { $ne: true };
      query.isExEmployee = { $ne: true };
    }
  }

  // Experience filter
  if (params.experience && params.experience !== 'ALL') {
    if (params.experience === 'experienced') {
      query['employmentDetails.hasPreviousExperience'] = true;
    } else if (params.experience === 'fresher') {
      query['employmentDetails.hasPreviousExperience'] = false;
    }
  }

  // Age Range filter
  if (params.ageRange && params.ageRange !== 'ALL') {
    if (params.ageRange === 'under-21') {
      query['personalDetails.age'] = { $lt: 21 };
    } else if (params.ageRange === '21-25') {
      query['personalDetails.age'] = { $gte: 21, $lte: 25 };
    } else if (params.ageRange === '26-30') {
      query['personalDetails.age'] = { $gte: 26, $lte: 30 };
    } else if (params.ageRange === '31-35') {
      query['personalDetails.age'] = { $gte: 31, $lte: 35 };
    } else if (params.ageRange === '36+') {
      query['personalDetails.age'] = { $gte: 36 };
    }
  }

  // Gender filter
  if (params.gender && params.gender !== 'ALL') {
    query['personalDetails.gender'] = params.gender;
  }

  // Date filters
  const now = new Date();
  if (params.dateRange === 'today') {
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    query.submittedAt = { $gte: startOfDay };
  } else if (params.dateRange === '7days') {
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    query.submittedAt = { $gte: sevenDaysAgo };
  } else if (params.dateRange === '30days') {
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    query.submittedAt = { $gte: thirtyDaysAgo };
  } else if (params.startDate || params.endDate) {
    const dateQuery: any = {};
    if (params.startDate) {
      dateQuery.$gte = new Date(params.startDate);
    }
    if (params.endDate) {
      const end = new Date(params.endDate);
      end.setHours(23, 59, 59, 999);
      dateQuery.$lte = end;
    }
    query.submittedAt = dateQuery;
  }

  const requestedPage = Math.max(1, Number(params.page) || 1);
  const limit = Math.max(1, Math.min(100, Number(params.limit) || 10));

  let sortField = 'submittedAt';
  let sortDir: 1 | -1 = -1;

  if (params.sortBy) {
    if (params.sortBy === 'name') sortField = 'personalDetails.fullName';
    else if (params.sortBy === 'applicationId') sortField = 'applicationId';
    else if (params.sortBy === 'role') sortField = 'preferredJobRole';
    else if (params.sortBy === 'status') sortField = 'applicationStatus';
    else sortField = params.sortBy;
  }

  if (params.sortOrder === 'asc') {
    sortDir = 1;
  }

  const totalCount = await Candidate.countDocuments(query);
  const totalPages = Math.ceil(totalCount / limit) || 1;
  const page = Math.min(requestedPage, totalPages);
  const skip = (page - 1) * limit;
  const candidates = await Candidate.find(query)
      .sort({ [sortField]: sortDir })
      .skip(skip)
      .limit(limit)
      .lean();

  return {
    candidates: (candidates as any[]).map((c) => ({
      ...c,
      _id: String(c._id),
      personalDetails: c.personalDetails
        ? {
            ...c.personalDetails,
            aadhaarNumber: maskAadhaar(c.personalDetails.aadhaarNumber),
            panNumber: maskPan(c.personalDetails.panNumber),
          }
        : c.personalDetails,
      submittedAt: c.submittedAt ? new Date(c.submittedAt).toISOString() : new Date().toISOString(),
      updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : new Date().toISOString(),
    })),
    pagination: {
      total: totalCount,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit) || 1,
    },
  };
}

export async function getCandidateById(idOrAppId: string): Promise<CandidateRecord | null> {
  await connectToDatabase();

  const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrAppId);
  const query = isObjectId
    ? { $or: [{ _id: idOrAppId }, { applicationId: idOrAppId }] }
    : { applicationId: idOrAppId };

  const candidate = await Candidate.findOne(query).lean();
  if (!candidate) return null;

  return {
    ...(candidate as any),
    _id: String((candidate as any)._id),
    submittedAt: (candidate as any).submittedAt ? new Date((candidate as any).submittedAt).toISOString() : new Date().toISOString(),
    updatedAt: (candidate as any).updatedAt ? new Date((candidate as any).updatedAt).toISOString() : new Date().toISOString(),
  } as unknown as CandidateRecord;
}

export async function updateCandidateStatus(
  idOrAppId: string,
  status: ApplicationStatus,
  notes?: string
): Promise<CandidateRecord | null> {
  await connectToDatabase();

  const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrAppId);
  const query = isObjectId
    ? { $or: [{ _id: idOrAppId }, { applicationId: idOrAppId }] }
    : { applicationId: idOrAppId };

  const update: any = {
    applicationStatus: status,
    updatedAt: new Date(),
  };

  if (notes !== undefined) {
    update.statusNotes = notes;
  }

  const updated = await Candidate.findOneAndUpdate(
    { ...query, isDeleted: { $ne: true } },
    update,
    { new: true }
  ).lean();
  if (!updated) return null;

  return {
    ...(updated as any),
    _id: String((updated as any)._id),
  } as unknown as CandidateRecord;
}

/** Marks a candidate as deleted while retaining the record and stored documents. */
export async function deleteCandidate(
  idOrAppId: string,
  deletedBy = 'HR'
): Promise<{ success: boolean; error?: string; candidate?: { id: string; applicationId: string; fullName: string } }> {
  await connectToDatabase();

  if (!idOrAppId || typeof idOrAppId !== 'string' || !idOrAppId.trim()) {
    return { success: false, error: 'Valid candidate ID is required' };
  }

  const cleanId = idOrAppId.trim();
  const isObjectId = /^[0-9a-fA-F]{24}$/.test(cleanId);
  const isAppId = /^RAP-\d{4}-\d{6}$/.test(cleanId);

  if (!isObjectId && !isAppId) {
    return { success: false, error: 'Invalid candidate ID format' };
  }

  const query = isObjectId
    ? { _id: cleanId }
    : { applicationId: cleanId };

  // 1. Locate the exact candidate record
  const candidate = await Candidate.findOne({ ...query, isDeleted: { $ne: true } });
  if (!candidate) {
    const existingCandidate = await Candidate.findOne(query).select('_id').lean();
    return {
      success: false,
      error: existingCandidate ? 'Candidate application is already deleted' : 'Candidate application not found',
    };
  }

  const candidateIdStr = candidate._id.toString();
  const appIdStr = candidate.applicationId;
  const candidateName = candidate.personalDetails?.fullName || 'Candidate';

  const deletion = await Candidate.updateOne(
    { _id: candidate._id, isDeleted: { $ne: true } },
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy,
      },
    }
  );
  if (deletion.modifiedCount !== 1) {
    return { success: false, error: 'Failed to move candidate to Deleted Candidates' };
  }

  return {
    success: true,
    candidate: {
      id: candidateIdStr,
      applicationId: appIdStr,
      fullName: candidateName,
    },
  };
}

export async function restoreCandidate(
  idOrAppId: string
): Promise<{ success: boolean; error?: string }> {
  await connectToDatabase();

  if (!idOrAppId || typeof idOrAppId !== 'string' || !idOrAppId.trim()) {
    return { success: false, error: 'Valid candidate ID is required' };
  }

  const cleanId = idOrAppId.trim();
  const isObjectId = /^[0-9a-fA-F]{24}$/.test(cleanId);
  const isAppId = /^RAP-\d{4}-\d{6}$/.test(cleanId);
  if (!isObjectId && !isAppId) {
    return { success: false, error: 'Invalid candidate ID format' };
  }

  const query = isObjectId ? { _id: cleanId } : { applicationId: cleanId };
  const restored = await Candidate.updateOne(
    { ...query, isDeleted: true },
    { $set: { isDeleted: false }, $unset: { deletedAt: '', deletedBy: '' } }
  );
  if (restored.modifiedCount === 1) return { success: true };

  const existingCandidate = await Candidate.findOne(query).select('_id isDeleted').lean();
  return {
    success: false,
    error: existingCandidate ? 'Candidate application is not deleted' : 'Candidate application not found',
  };
}

export async function getDashboardStats(): Promise<DashboardStats> {
  await connectToDatabase();

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const [total, todayCount, statusCounts, roleCountsAgg, genderCountsAgg] = await Promise.all([
    Candidate.countDocuments({ isDeleted: { $ne: true } }),
    Candidate.countDocuments({ isDeleted: { $ne: true }, submittedAt: { $gte: startOfToday } }),
    Candidate.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      {
        $group: {
          _id: '$applicationStatus',
          count: { $sum: 1 },
        },
      },
    ]),
    Candidate.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      {
        $group: {
          _id: '$preferredJobRole',
          count: { $sum: 1 },
        },
      },
    ]),
    Candidate.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      {
        $group: {
          _id: '$personalDetails.gender',
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const stats: DashboardStats = {
    total,
    today: todayCount,
    new: 0,
    underReview: 0,
    shortlisted: 0,
    rejected: 0,
    selected: 0,
    statusCounts: APPLICATION_STATUS_VALUES.reduce((counts, status) => {
      counts[status] = 0;
      return counts;
    }, {} as Record<ApplicationStatus, number>),
    roleCounts: {
      GOLD: 0,
      NIDHI: 0,
      MFI: 0,
      CHIT: 0,
      INSURANCE: 0,
      OTHER: 0,
    },
    genderCounts: {
      male: 0,
      female: 0,
    },
  };

  statusCounts.forEach((s) => {
    const status = APPLICATION_STATUS_VALUES.find((value) => value === s._id);
    if (status) stats.statusCounts[status] = s.count;

    if (s._id === 'NEW') stats.new = s.count;
    else if (s._id === 'UNDER_REVIEW') stats.underReview = s.count;
    else if (s._id === 'SHORTLISTED') stats.shortlisted = s.count;
    else if (s._id === 'REJECTED') stats.rejected = s.count;
    else if (s._id === 'SELECTED') stats.selected = s.count;
  });

  roleCountsAgg.forEach((r) => {
    if (['GOLD', 'NIDHI', 'MFI', 'CHIT', 'INSURANCE', 'OTHER'].includes(r._id)) {
      stats.roleCounts[r._id as PreferredJobRole] = r.count;
    }
  });

  genderCountsAgg.forEach((g) => {
    if (g._id === 'Male') stats.genderCounts.male = g.count;
    else if (g._id === 'Female') stats.genderCounts.female = g.count;
  });

  return stats;
}
