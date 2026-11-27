import { StarRating } from './StarRating';
import type { DoctorRating } from '../../services/feedbackApi';

export function DoctorRatingBadge({ rating }: { rating?: DoctorRating }) {
  if (!rating || rating.review_count === 0) {
    return <span className="text-xs text-slate-400">No reviews yet</span>;
  }
  return (
    <div className="inline-flex items-center gap-1.5">
      <StarRating value={rating.avg_rating} size="sm" />
      <span className="text-xs font-medium text-slate-700 tabular-nums">
        {Number(rating.avg_rating).toFixed(1)}
      </span>
      <span className="text-xs text-slate-500">({rating.review_count})</span>
    </div>
  );
}