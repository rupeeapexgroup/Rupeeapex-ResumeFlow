'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import {
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Trash2,
  RotateCcw,
  CheckCircle2,
  X,
} from 'lucide-react';

export default function AdminTrashPage() {
  const [deletedCandidates, setDeletedCandidates] = useState<any[]>([]);
  const [deletedLoading, setDeletedLoading] = useState(true);
  const [deletedPagination, setDeletedPagination] = useState({
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 1,
  });

  const [candidateToRestore, setCandidateToRestore] = useState<{
    id: string;
    applicationId: string;
    fullName: string;
  } | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoreErrorMessage, setRestoreErrorMessage] = useState<string | null>(null);
  const [restoreSuccessMessage, setRestoreSuccessMessage] = useState<string | null>(null);

  const fetchDeletedCandidates = useCallback(async (pageToLoad = 1) => {
    setDeletedLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(pageToLoad));
      params.set('limit', '10');
      params.set('deleted', 'true');

      const res = await fetch(`/api/candidates?${params.toString()}`);
      if (!res.ok) {
        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }
        throw new Error('Failed to fetch');
      }

      const data = await res.json();
      setDeletedCandidates(data.candidates || []);
      setDeletedPagination(data.pagination || { total: 0, page: 1, limit: 10, totalPages: 1 });
    } catch (err) {
      console.error('Error fetching deleted candidates:', err);
    } finally {
      setDeletedLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDeletedCandidates(1);
  }, [fetchDeletedCandidates]);

  const handleConfirmRestore = async () => {
    if (!candidateToRestore) return;
    setRestoringId(candidateToRestore.id);
    setRestoreErrorMessage(null);
    try {
      const res = await fetch(`/api/candidates/${candidateToRestore.id}/restore`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to restore candidate.');
      setCandidateToRestore(null);
      setRestoreSuccessMessage('Candidate restored successfully.');
      setTimeout(() => setRestoreSuccessMessage(null), 5000);
      fetchDeletedCandidates(deletedPagination.page);
    } catch (err: any) {
      console.error('Error restoring candidate:', err);
      setRestoreErrorMessage(err?.message || 'Failed to restore candidate.');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <AdminSidebar />

      <main className="flex-1 lg:pl-64 flex flex-col">
        {/* Header */}
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sticky top-0 z-20">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Trash</h1>
            <p className="text-xs text-slate-500">
              View and restore deleted candidate applications
            </p>
          </div>
        </header>

        <div className="p-6 space-y-6 max-w-7xl w-full">
          {/* Restore Success Banner */}
          {restoreSuccessMessage && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center justify-between text-xs text-emerald-800 animate-fadeIn shadow-sm">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 text-[#006B3C] shrink-0" />
                <span>{restoreSuccessMessage}</span>
              </div>
              <button
                onClick={() => setRestoreSuccessMessage(null)}
                className="text-emerald-600 hover:text-emerald-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Deleted Candidates</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {deletedPagination.total} candidate records retained
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchDeletedCandidates(deletedPagination.page)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
                disabled={deletedLoading}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${deletedLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-semibold">
                  <tr>
                    <th className="px-4 py-3.5">Application ID</th>
                    <th className="px-4 py-3.5">Candidate Name</th>
                    <th className="px-4 py-3.5">Candidate Email</th>
                    <th className="px-4 py-3.5">Mobile Number</th>
                    <th className="px-4 py-3.5">Application Date</th>
                    <th className="px-4 py-3.5">Deleted Date</th>
                    <th className="px-4 py-3.5">Deleted By</th>
                    <th className="px-4 py-3.5">Resume</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {deletedLoading ? (
                    <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-400">Loading deleted candidates...</td></tr>
                  ) : deletedCandidates.length === 0 ? (
                    <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">No deleted candidates.</td></tr>
                  ) : deletedCandidates.map((candidate) => (
                    <tr key={candidate._id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3.5 font-mono font-bold text-[#006B3C]">
                        <Link href={`/admin/candidates/${candidate._id}`} className="hover:underline">
                          {candidate.applicationId}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-900">
                        {candidate.personalDetails?.fullName || 'NIL'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {candidate.personalDetails?.email || 'NIL'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {candidate.personalDetails?.mobileNumber || 'NIL'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-500 whitespace-nowrap">
                        {candidate.submittedAt
                          ? new Date(candidate.submittedAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : 'NIL'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-500 whitespace-nowrap">
                        {candidate.deletedAt
                          ? new Date(candidate.deletedAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : 'NIL'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {candidate.deletedBy || 'HR'}
                      </td>
                      <td className="px-4 py-3.5">
                        {candidate.resumeStorageKey ? (
                          <a
                            href={`/api/candidates/${candidate._id}/resume`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#006B3C] hover:underline font-semibold"
                          >
                            View
                          </a>
                        ) : 'NIL'}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/admin/candidates/${candidate._id}`}
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700 font-medium"
                          >
                            View
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreErrorMessage(null);
                              setCandidateToRestore({
                                id: candidate._id,
                                applicationId: candidate.applicationId,
                                fullName: candidate.personalDetails?.fullName || 'Candidate',
                              });
                            }}
                            disabled={restoringId === candidate._id}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-[#006B3C] border border-emerald-200 rounded-lg font-semibold disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {restoringId === candidate._id ? 'Restoring...' : 'Restore'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="p-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-slate-600">
                Page <strong>{deletedPagination.page}</strong> of <strong>{deletedPagination.totalPages}</strong>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  disabled={deletedPagination.page <= 1 || deletedLoading}
                  onClick={() => fetchDeletedCandidates(1)}
                  aria-label="First deleted candidates page"
                  className="px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50"
                >
                  &lt;&lt;
                </button>
                <button
                  disabled={deletedPagination.page <= 1 || deletedLoading}
                  onClick={() => fetchDeletedCandidates(deletedPagination.page - 1)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>
                <button
                  disabled={deletedPagination.page >= deletedPagination.totalPages || deletedLoading}
                  onClick={() => fetchDeletedCandidates(deletedPagination.page + 1)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  disabled={deletedPagination.page >= deletedPagination.totalPages || deletedLoading}
                  onClick={() => fetchDeletedCandidates(deletedPagination.totalPages)}
                  aria-label="Last deleted candidates page"
                  className="px-3 py-1.5 border border-slate-300 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50"
                >
                  &gt;&gt;
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Restore Confirmation Modal */}
        {candidateToRestore && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
            <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden transform transition-all">
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-100 text-[#006B3C] flex items-center justify-center shrink-0">
                    <RotateCcw className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Restore Candidate Application
                    </h3>
                    <p className="text-xs text-slate-500">Return to active Candidate Applications</p>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                  <div className="text-xs text-slate-500">Candidate:</div>
                  <div className="text-sm font-bold text-slate-900">
                    {candidateToRestore.fullName}
                  </div>
                  <div className="font-mono text-xs font-semibold text-[#006B3C]">
                    {candidateToRestore.applicationId}
                  </div>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed font-medium">
                  Are you sure you want to restore this candidate to active Candidate Applications?
                </p>

                {restoreErrorMessage && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                    {restoreErrorMessage}
                  </div>
                )}
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={restoringId === candidateToRestore.id}
                  onClick={() => {
                    setCandidateToRestore(null);
                    setRestoreErrorMessage(null);
                  }}
                  className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={restoringId === candidateToRestore.id}
                  onClick={handleConfirmRestore}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#006B3C] hover:bg-[#005530] text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50 shadow-sm"
                >
                  {restoringId === candidateToRestore.id ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Restoring...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
