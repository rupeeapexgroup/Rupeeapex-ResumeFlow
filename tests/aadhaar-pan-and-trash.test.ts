import assert from 'assert';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import {
  AADHAAR_ERROR_MESSAGE,
  PAN_ERROR_MESSAGE,
  candidateApplicationSchema,
  isValidAadhaar,
  isValidPan,
} from '../src/lib/validation';
import { maskAadhaar, maskPan } from '../src/lib/formatters';
import {
  submitApplication,
  getCandidates,
  getCandidateById,
  deleteCandidate,
  restoreCandidate,
  getDashboardStats,
} from '../src/services/candidateService';
import { exportCandidatesToExcel } from '../src/services/excelService';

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
const VERHOEFF_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

function generateVerhoeffAadhaar(prefix11: string): string {
  let c = 0;
  for (let i = 0; i < prefix11.length; i++) {
    const digit = Number(prefix11[prefix11.length - 1 - i]);
    c = VERHOEFF_D[c][VERHOEFF_P[(i + 1) % 8][digit]];
  }
  return prefix11 + String(VERHOEFF_INV[c]);
}

function buildValidPayload(aadhaarNumber: string, panNumber = 'ABCDE1234F') {
  return {
    personalDetails: {
      fullName: 'Test Candidate',
      dateOfBirth: '1998-05-15',
      age: 28,
      gender: 'Male' as const,
      bloodGroup: 'O+',
      maritalStatus: 'Unmarried' as const,
      marriageDate: '',
      fathersName: 'Test Father',
      mothersName: 'Test Mother',
      spouseName: '',
      mobileNumber: '9876543210',
      alternativeMobileNumber: '',
      email: 'test.candidate@example.com',
      aadhaarNumber,
      panNumber,
      drivingLicenseNumber: '',
      bankAccountNumber: '',
      ifscCode: '',
      bankBranchName: '',
    },
    familyDetails: {},
    addressDetails: {
      permanentAddress: {
        doorNoStreet: '12 Main St',
        villageOrArea: 'Anna Nagar',
        taluk: 'Chennai',
        district: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600040',
      },
      temporaryAddress: {
        doorNoStreet: '12 Main St',
        villageOrArea: 'Anna Nagar',
        taluk: 'Chennai',
        district: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600040',
      },
      sameAsPermanent: true,
    },
    educationDetails: {
      highestQualification: 'B.Com',
      educationDetails: 'Commerce',
      institutionName: 'Madras University',
      passingYear: '2020',
      additionalQualification: '',
      percentageOrGrade: '75%',
    },
    employmentDetails: {
      hasPreviousExperience: false,
      previouslyWorkedHere: false,
    },
    preferredJobRole: 'GOLD' as const,
    preferredJobRoleOther: '',
    preferredJobLocation: 'Chennai',
    referenceDetails: {
      referralSource: 'Walk-in Direct' as const,
      referrerName: '',
      referrerContact: '',
      additionalRemarks: '',
    },
    declarationAccepted: true as const,
  };
}

async function runTests() {
  console.log('--- Running Aadhaar, PAN, Masking, and Deleted Candidates Tests ---');

  const validAadhaar1 = generateVerhoeffAadhaar('23456789012');
  const validAadhaar2 = generateVerhoeffAadhaar('98765432109');
  const invalidChecksumAadhaar =
    validAadhaar1.slice(0, 11) + String((Number(validAadhaar1[11]) + 1) % 10);

  // 1. Aadhaar unit tests
  assert.strictEqual(isValidAadhaar(validAadhaar1), true, 'Valid Aadhaar with Verhoeff checksum should pass');
  assert.strictEqual(isValidAadhaar(validAadhaar2), true, 'Valid Aadhaar starting with 9 should pass');
  assert.strictEqual(isValidAadhaar('0' + validAadhaar1.slice(1)), false, 'Aadhaar starting with 0 must be rejected');
  assert.strictEqual(isValidAadhaar('1' + validAadhaar1.slice(1)), false, 'Aadhaar starting with 1 must be rejected');
  assert.strictEqual(isValidAadhaar(validAadhaar1.slice(0, 11)), false, '11-digit Aadhaar must be rejected');
  assert.strictEqual(isValidAadhaar(validAadhaar1 + '1'), false, '13-digit Aadhaar must be rejected');
  assert.strictEqual(isValidAadhaar('000000000000'), false, 'All-zero Aadhaar must be rejected');
  assert.strictEqual(isValidAadhaar('222222222222'), false, 'Repeated-digit Aadhaar must be rejected');
  assert.strictEqual(isValidAadhaar('999999999999'), false, 'Repeated-digit 9s Aadhaar must be rejected');
  assert.strictEqual(isValidAadhaar(invalidChecksumAadhaar), false, 'Bad Verhoeff checksum must be rejected');
  assert.strictEqual(isValidAadhaar('23456789012A'), false, 'Non-numeric Aadhaar must be rejected');

  const badAadhaarSchema = candidateApplicationSchema.safeParse(buildValidPayload(invalidChecksumAadhaar));
  assert.strictEqual(badAadhaarSchema.success, false, 'Schema must block invalid Aadhaar');
  if (!badAadhaarSchema.success) {
    assert.strictEqual(
      badAadhaarSchema.error.errors[0].message,
      AADHAAR_ERROR_MESSAGE,
      'Exact Aadhaar validation message must be returned'
    );
  }
  console.log('✓ Aadhaar validation tests passed');

  // 2. PAN unit tests
  assert.strictEqual(isValidPan('ABCDE1234F'), true, 'Valid PAN should pass');
  assert.strictEqual(isValidPan('abcde1234f'), true, 'Lowercase PAN should validate after uppercase normalization');
  assert.strictEqual(isValidPan('ABCDE1234'), false, '9-char PAN must be rejected');
  assert.strictEqual(isValidPan('ABCDE1234FG'), false, '11-char PAN must be rejected');
  assert.strictEqual(isValidPan('12345ABCDE'), false, 'Incorrect character positions must be rejected');
  assert.strictEqual(isValidPan('AB1DE1234F'), false, 'Digit in letter position must be rejected');
  assert.strictEqual(isValidPan('ABCDE12345'), false, 'Digit in last letter position must be rejected');
  assert.strictEqual(isValidPan('ABCDE123$F'), false, 'Special characters in PAN must be rejected');

  const lowerPanSchema = candidateApplicationSchema.safeParse(buildValidPayload(validAadhaar1, 'abcde1234f'));
  assert.strictEqual(lowerPanSchema.success, true, 'Lowercase PAN should be accepted and normalized');
  if (lowerPanSchema.success) {
    assert.strictEqual(lowerPanSchema.data.personalDetails.panNumber, 'ABCDE1234F', 'PAN must be converted to uppercase');
  }

  const badPanSchema = candidateApplicationSchema.safeParse(buildValidPayload(validAadhaar1, 'INVALID123'));
  assert.strictEqual(badPanSchema.success, false, 'Schema must block invalid PAN');
  if (!badPanSchema.success) {
    assert.strictEqual(
      badPanSchema.error.errors[0].message,
      PAN_ERROR_MESSAGE,
      'Exact PAN validation message must be returned'
    );
  }
  console.log('✓ PAN validation tests passed');

  // 3. Masking tests
  assert.strictEqual(maskAadhaar(validAadhaar1), 'XXXXXXXX' + validAadhaar1.slice(-4), 'Aadhaar must be masked');
  assert.strictEqual(maskPan('ABCDE1234F'), 'XXXXXX234F', 'PAN must be masked');
  console.log('✓ Masking tests passed');

  // 4. Deleted Candidates & Restore integration tests (in-memory MongoDB)
  const mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  const tinyPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

  try {
    const sub1 = await submitApplication(
      candidateApplicationSchema.parse(buildValidPayload(validAadhaar1, 'ABCDE1234F')),
      tinyPng,
      'photo.png',
      tinyPdf,
      'resume.pdf'
    );

    const activeBefore = await getCandidates({ page: 1, limit: 10 }, false);
    assert.strictEqual(activeBefore.pagination.total, 1, '1 active candidate initially');
    assert.strictEqual(
      activeBefore.candidates[0].personalDetails.aadhaarNumber,
      'XXXXXXXX' + validAadhaar1.slice(-4),
      'List view must mask Aadhaar'
    );
    assert.strictEqual(
      activeBefore.candidates[0].personalDetails.panNumber,
      'XXXXXX234F',
      'List view must mask PAN'
    );

    // Detail view keeps full values for authorized HR
    const detailBefore = await getCandidateById(sub1.candidateId);
    assert.strictEqual(detailBefore?.personalDetails.aadhaarNumber, validAadhaar1, 'Detail view returns full Aadhaar');
    assert.strictEqual(detailBefore?.personalDetails.panNumber, 'ABCDE1234F', 'Detail view returns full PAN');

    // Soft delete
    const delRes = await deleteCandidate(sub1.candidateId, 'RAHR-C213');
    assert.strictEqual(delRes.success, true, 'Soft delete must succeed');

    const activeAfterDelete = await getCandidates({ page: 1, limit: 10 }, false);
    assert.strictEqual(activeAfterDelete.pagination.total, 0, 'Deleted candidate must not appear in active list');

    const deletedList = await getCandidates({ page: 1, limit: 10 }, true);
    assert.strictEqual(deletedList.pagination.total, 1, 'Deleted candidate must appear in Deleted Candidates');
    assert.strictEqual(deletedList.candidates[0].deletedBy, 'RAHR-C213', 'deletedBy must be recorded');
    assert.ok(deletedList.candidates[0].deletedAt, 'deletedAt must be recorded');

    const statsAfterDelete = await getDashboardStats();
    assert.strictEqual(statsAfterDelete.total, 0, 'Dashboard stats must exclude deleted candidates');

    const excelWhileDeleted = await exportCandidatesToExcel({});
    assert.ok(excelWhileDeleted.length > 0, 'Excel export should succeed with 0 active candidates');

    // Restore
    const restoreRes = await restoreCandidate(sub1.candidateId);
    assert.strictEqual(restoreRes.success, true, 'Restore must succeed');

    const activeAfterRestore = await getCandidates({ page: 1, limit: 10 }, false);
    assert.strictEqual(activeAfterRestore.pagination.total, 1, 'Restored candidate must return to active list');
    assert.strictEqual(activeAfterRestore.candidates[0]._id, sub1.candidateId, 'No duplicate record created');

    const deletedAfterRestore = await getCandidates({ page: 1, limit: 10 }, true);
    assert.strictEqual(deletedAfterRestore.pagination.total, 0, 'Restored candidate must be removed from Deleted Candidates');

    const detailAfterRestore = await getCandidateById(sub1.candidateId);
    assert.strictEqual(detailAfterRestore?.personalDetails.aadhaarNumber, validAadhaar1, 'Aadhaar preserved after restore');
    assert.strictEqual(detailAfterRestore?.personalDetails.panNumber, 'ABCDE1234F', 'PAN preserved after restore');
    assert.ok(detailAfterRestore?.resumeStorageKey, 'Resume reference preserved after restore');

    const statsAfterRestore = await getDashboardStats();
    assert.strictEqual(statsAfterRestore.total, 1, 'Dashboard stats must include restored candidate');

    console.log('✓ Deleted Candidates & Restore tests passed');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }

  console.log('ALL TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
