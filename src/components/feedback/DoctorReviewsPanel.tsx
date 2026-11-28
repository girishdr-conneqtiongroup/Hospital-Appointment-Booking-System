import { useEffect, useMemo, useState } from 'react';
import { EyeOff, MessageSquare, Star, User } from 'lucide-react';
import {
  feedbackApi,
  type DoctorRating,
  type DoctorReview,
  type MyReview,
} from '../../services/feedbackApi';
import { formatDisplayDateTime } from '../../utils/rules';
import { Modal } from '../common/Modal';
import { DoctorRatingBadge } from './DoctorRatingBadge';
import { StarRating } from './StarRating';

export interface MergedDoctorReview {
  review_id: number;
  appointment_id: number;
  rating: number;
  comment_text?: string | null;
  patient_name?: string;
  created_on?: string;
  updated_on?: string | null;
  isOwn: boolean;
  is_visible: 'Y' | 'N';
}

export function mergeDoctorAndOwnReviews(
  publicReviews: DoctorReview[],
  myReviews: MyReview[],
  doctorId: number,
): MergedDoctorReview[] {
  const ownForDoctor = myReviews.filter((r) => Number(r.doctor_id) === Number(doctorId));
  const ownById = new Map<number, MyReview>(ownForDoctor.map((r) => [r.review_id, r]));

  const merged: MergedDoctorReview[] = [];
  const seenIds = new Set<number>();

  for (const own of ownForDoctor) {
    seenIds.add(own.review_id);
    merged.push({
      review_id: own.review_id,
      appointment_id: own.appointment_id,
      rating: own.rating,
      comment_text: own.comment_text,
      patient_name: 'You',
      created_on: own.created_on,
      updated_on: own.updated_on,
      isOwn: true,
      is_visible: own.is_visible,
    });
  }

  for (const pub of publicReviews) {
    if (seenIds.has(pub.review_id)) continue;
    seenIds.add(pub.review_id);
    const matchingOwn = ownById.get(pub.review_id);
    merged.push({
      review_id: pub.review_id,
      appointment_id: pub.appointment_id,
      rating: pub.rating,
      comment_text: pub.comment_text,
      patient_name: matchingOwn ? 'You' : pub.patient_name || 'Patient',
      created_on: pub.created_on,
      updated_on: matchingOwn?.updated_on ?? null,
      isOwn: Boolean(matchingOwn),
      is_visible: matchingOwn?.is_visible ?? 'Y',
    });
  }

  return merged.sort((a, b) => {
    if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1;
    const ta = new Date(a.updated_on || a.created_on || 0).getTime() || 0;
    const tb = new Date(b.updated_on || b.created_on || 0).getTime() || 0;
    return tb - ta;
  });
}

interface DoctorReviewsPanelProps {
  doctorId: number;
  doctorName: string;
  specialization?: string | null;
  ratingSummary?: DoctorRating;
  myReviews?: MyReview[];
  hideTitle?: boolean;
  className?: string;
}

export function DoctorReviewsPanel({
  doctorId,
  doctorName,
  specialization,
  ratingSummary,
  myReviews = [],
  hideTitle = false,
  className = '',
}: DoctorReviewsPanelProps) {
  const [publicReviews, setPublicReviews] = useState<DoctorReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    feedbackApi
      .doctorReviews(doctorId)
      .then((items) => {
        if (!active) return;
        setPublicReviews(items);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load doctor reviews');
        setPublicReviews([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [doctorId]);

  const mergedReviews = useMemo(
    () => mergeDoctorAndOwnReviews(publicReviews, myReviews, doctorId),
    [publicReviews, myReviews, doctorId],
  );

  const ownReviews = useMemo(
    () => mergedReviews.filter((r) => r.isOwn),
    [mergedReviews],
  );
  const otherReviewsCount = mergedReviews.length - ownReviews.length;

  const summarySubtitle = loading
    ? 'Loading patient feedback...'
    : mergedReviews.length === 0
      ? 'No reviews submitted yet.'
      : ownReviews.length > 0
        ? `${mergedReviews.length} review${mergedReviews.length === 1 ? '' : 's'} (${ownReviews.length} yours, ${otherReviewsCount} from other patients)`
        : `${mergedReviews.length} review${mergedReviews.length === 1 ? '' : 's'} from patients`;

  return (
    <section
      aria-label={`Patient reviews for ${doctorName}`}
      className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-5 ${className}`}
    >
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {!hideTitle && (
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <MessageSquare className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span>Patient Reviews & Ratings · {doctorName}</span>
            </h3>
          )}
          <p className={hideTitle ? 'text-xs text-slate-600' : 'mt-0.5 text-xs text-slate-500'}>
            {!hideTitle && specialization ? `${specialization} · ` : ''}
            {summarySubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {ownReviews.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              <span>Your rating: {ownReviews[0].rating}/5</span>
            </span>
          )}
          <DoctorRatingBadge rating={ratingSummary} />
        </div>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2.5">
          <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
        </div>
      ) : error ? (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          {error}
        </div>
      ) : mergedReviews.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center">
          <Star className="mx-auto h-5 w-5 text-slate-400" aria-hidden="true" />
          <p className="mt-1.5 text-sm font-medium text-slate-800">
            No patient reviews yet for {doctorName}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Reviews appear here after patients complete their visits and share feedback.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {mergedReviews.map((review) => (
            <article
              key={review.review_id}
              className={`rounded-xl border p-3.5 ${
                review.isOwn
                  ? 'border-teal-200 bg-teal-50/40'
                  : 'border-slate-200 bg-slate-50/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <User
                      className={`h-3.5 w-3.5 ${review.isOwn ? 'text-teal-700' : 'text-slate-500'}`}
                      aria-hidden="true"
                    />
                    <span>{review.isOwn ? 'You' : review.patient_name || 'Patient'}</span>
                  </span>
                  {review.isOwn && (
                    <span className="rounded bg-teal-700 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                      Your review
                    </span>
                  )}
                  {review.isOwn && review.is_visible === 'N' && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                      <EyeOff className="h-3 w-3" aria-hidden="true" />
                      <span>Hidden by moderator</span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <StarRating value={review.rating} size="sm" />
                  <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    {review.rating}/5
                  </span>
                  {(review.updated_on || review.created_on) && (
                    <span className="text-xs text-slate-400">
                      · {formatDisplayDateTime(review.updated_on || review.created_on)}
                    </span>
                  )}
                </div>
              </div>

              <p className="mt-2 text-sm text-slate-700">
                {review.comment_text?.trim() ? (
                  review.comment_text
                ) : (
                  <span className="italic text-slate-400">Rated without written comment.</span>
                )}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

interface DoctorReviewsModalProps {
  open: boolean;
  doctorId: number | null;
  doctorName: string;
  specialization?: string | null;
  ratingSummary?: DoctorRating;
  myReviews?: MyReview[];
  onClose: () => void;
}

export function DoctorReviewsModal({
  open,
  doctorId,
  doctorName,
  specialization,
  ratingSummary,
  myReviews = [],
  onClose,
}: DoctorReviewsModalProps) {
  return (
    <Modal
      open={open && doctorId != null}
      title={`Patient Reviews · ${doctorName}`}
      subtitle={specialization || 'Verified patient ratings and written feedback'}
      onClose={onClose}
      maxWidth="lg"
    >
      {doctorId != null && (
        <DoctorReviewsPanel
          doctorId={doctorId}
          doctorName={doctorName}
          specialization={specialization}
          ratingSummary={ratingSummary}
          myReviews={myReviews}
          hideTitle
          className="border-0 p-0 sm:p-0"
        />
      )}
    </Modal>
  );
}
