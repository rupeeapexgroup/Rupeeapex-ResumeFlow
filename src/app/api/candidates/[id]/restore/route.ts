import { NextRequest, NextResponse } from 'next/server';
import { verifySessionFromRequest } from '@/lib/auth';
import { restoreCandidate } from '@/services/candidateService';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await verifySessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized: HR access required' }, { status: 401 });
  }

  try {
    const result = await restoreCandidate(params.id);
    if (!result.success) {
      const status = result.error === 'Candidate application not found' ? 404 : 400;
      return NextResponse.json({ error: result.error }, { status });
    }

    return NextResponse.json({ success: true, message: 'Candidate restored successfully.' });
  } catch (err) {
    console.error('Error restoring candidate:', err);
    return NextResponse.json({ error: 'Failed to restore candidate' }, { status: 500 });
  }
}
