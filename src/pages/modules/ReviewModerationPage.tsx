import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { isEndpointNotDeployedError } from '../../services/apiClient';
import { feedbackApi, type AdminReview } from '../../services/feedbackApi';
import { formatDisplayDateTime } from '../../utils/rules';
import { DataTable, type DataColumn } from '../../components/common/DataTable';
import { MissingEndpointBanner } from '../../components/common/MissingEndpointBanner';
import { StarRating } from '../../components/feedback/StarRating';
import { UnauthorizedView } from '../../components/layout/UnauthorizedView';
import { PersonAvatar } from '../../components/common/PersonAvatar';

type VisibilityFilter = 'ALL' | 'Y' | 'N';
type RatingFilter = 'ALL' | '5' | '4' | '3' | '2' | '1';

function formatDoctorLabel(review: AdminReview): string {
  const raw = (review.doctor_name || '').trim();
  if (!raw) return `Doctor #${review.doctor_id}`;
  return /^dr\.?\s/i.test(raw) ? raw : `Dr. ${raw}`;
}

export function ReviewModerationPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [missingEndpoint, setMissingEndpoint] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<VisibilityFilter>('ALL');
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>('ALL');

  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  const loadReviews = useCallback(
    async (silent = false) => {
      if (!isAdmin) return;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setMissingEndpoint(null);
      try {
        const list = await feedbackApi.allReviews();
        setReviews(list);
      } catch (err) {
        if (isEndpointNotDeployedError(err)) {
          setMissingEndpoint('GET /feedback/reviews');
        }
        notify(err instanceof Error ? err.message : 'Failed to load reviews', 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAdmin, notify],
  );

  useEffect(() => {
    void loadReviews(false);
  }, [loadReviews]);

  const handleToggleVisibility = async (review: AdminReview) => {
    const nextVisible: 'Y' | 'N' = review.is_visible === 'Y' ? 'N' : 'Y';
    setTogglingId(review.review_id);
    setMissingEndpoint(null);
    try {
      await feedbackApi.setVisibility(review.review_id, nextVisible);
      setReviews((prev) =>
        prev.map((item) =>
          item.review_id === review.review_id ? { ...item, is_visible: nextVisible } : item,
        ),
      );
      notify(
        nextVisible === 'N'
          ? `Review #${review.review_id} hidden from public doctor listings`
          : `Review #${review.review_id} is now visible`,
        'success',
      );
    } catch (err) {
      if (isEndpointNotDeployedError(err)) {
        setMissingEndpoint(`POST /feedback/reviews/${review.review_id}/visibility`);
      }
      notify(
        err instanceof Error ? err.message : 'Unable to update review visibility',
        'error',
      );
    } finally {
      setTogglingId(null);
    }
  };

  const filteredReviews = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reviews.filter((r) => {
      if (statusFilter !== 'ALL' && r.is_visible !== statusFilter) return false;
      if (ratingFilter !== 'ALL' && Number(r.rating) !== Number(ratingFilter)) return false;
      if (!q) return true;
      return (
        String(r.review_id).includes(q) ||
        String(r.appointment_id).includes(q) ||
        (r.doctor_name || '').toLowerCase().includes(q) ||
        (r.patient_name || '').toLowerCase().includes(q) ||
        (r.comment_text || '').toLowerCase().includes(q)
      );
    });
  }, [reviews, search, statusFilter, ratingFilter]);

  const stats = useMemo(() => {
    const total = reviews.length;
    const visible = reviews.filter((r) => r.is_visible === 'Y').length;
    const hidden = total - visible;
    const avg =
      total > 0
        ? (reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) / total).toFixed(1)
        : '—';
    return { total, visible, hidden, avg };
  }, [reviews]);

  if (!isAdmin) {
    return (
      <UnauthorizedView
        attemptedRoute="#/review-moderation"
        onBackToDashboard={() => {
          window.location.hash = '#/dashboard';
        }}
      />
    );
  }

  const columns: DataColumn<AdminReview>[] = [
    {
      key: 'id',
      header: 'Review',
      render: (row) => (
        <div>
          <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
            #{row.review_id}
          </span>
          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
            Appt #{row.appointment_id}
          </p>
        </div>
      ),
    },
    {
      key: 'doctor',
      header: 'Doctor',
      render: (row) => {
        const docLabel = formatDoctorLabel(row);
        return (
          <div className="flex items-center gap-2">
            <PersonAvatar name={docLabel} size="xs" />
            <span className="font-medium text-slate-900 whitespace-nowrap">{docLabel}</span>
          </div>
        );
      },
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (row) => {
        const patientLabel = row.patient_name || `Patient #${row.patient_id}`;
        return (
          <div className="flex items-center gap-2">
            <PersonAvatar name={patientLabel} size="xs" />
            <span className="text-slate-700 whitespace-nowrap">{patientLabel}</span>
          </div>
        );
      },
    },
    {
      key: 'rating',
      header: 'Rating',
      render: (row) => (
        <div className="flex items-center gap-2 whitespace-nowrap">
          <StarRating value={Number(row.rating || 0)} size="sm" />
          <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
            {row.rating}/5
          </span>
        </div>
      ),
    },
    {
      key: 'comment',
      header: 'Comment',
      render: (row) =>
        row.comment_text && row.comment_text.trim() ? (
          <p
            className="max-w-sm text-xs text-slate-700 line-clamp-2"
            title={row.comment_text}
          >
            {row.comment_text}
          </p>
        ) : (
          <span className="text-xs italic text-slate-400">No comment</span>
        ),
    },
    {
      key: 'status',
      header: 'Visibility',
      render: (row) =>
        row.is_visible === 'Y' ? (
          <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 whitespace-nowrap">
            Visible
          </span>
        ) : (
          <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 whitespace-nowrap">
            Hidden
          </span>
        ),
    },
    {
      key: 'created_on',
      header: 'Submitted',
      render: (row) => (
        <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
          {formatDisplayDateTime(row.created_on)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Moderation',
      align: 'right',
      render: (row) => {
        const isVisible = row.is_visible === 'Y';
        const isBusy = togglingId === row.review_id;
        return (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleToggleVisibility(row)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
              isVisible
                ? 'border-slate-300 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900'
                : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            {isVisible ? (
              <>
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isBusy ? 'Hiding…' : 'Hide'}</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isBusy ? 'Showing…' : 'Show'}</span>
              </>
            )}
          </button>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Review Moderation</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            View all patient feedback across doctors—including hidden reviews—and toggle public visibility.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReviews(true)}
          disabled={loading || refreshing}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 sm:self-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Reviews</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-emerald-600 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Publicly Visible</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.visible}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-amber-500 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Hidden Reviews</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {stats.hidden}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Overall Average</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.avg === '—' ? '—' : `${stats.avg} / 5`}
          </p>
        </div>
      </div>

      {missingEndpoint && (
        <MissingEndpointBanner
          endpoint={missingEndpoint}
          description="Ensure Oracle ORDS feedback handlers (including oracle_scripts/23_fb_reviews_ords_mutations.sql) or OIC HOSPITAL_FEEDBACK_API are deployed."
        />
      )}

      <DataTable
        rows={filteredReviews}
        columns={columns}
        getRowKey={(row) => row.review_id}
        loading={loading}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search doctor, patient, comment, or ID..."
        filters={
          <>
            <select
              aria-label="Filter reviews by visibility"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as VisibilityFilter)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="Y">Visible</option>
              <option value="N">Hidden</option>
            </select>
            <select
              aria-label="Filter reviews by rating"
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value as RatingFilter)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="ALL">All Ratings</option>
              <option value="5">5 Stars</option>
              <option value="4">4 Stars</option>
              <option value="3">3 Stars</option>
              <option value="2">2 Stars</option>
              <option value="1">1 Star</option>
            </select>
          </>
        }
        emptyTitle="No reviews match the current filters"
        emptyDescription="Patient feedback submitted after completed appointments appears here for moderation."
      />
    </div>
  );
}
