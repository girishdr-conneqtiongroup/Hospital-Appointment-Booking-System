import { useEffect, useState } from 'react';
import { Modal } from '../common/Modal';
import { StarRating } from './StarRating';
import { useToast } from '../../context/ToastContext';
import { feedbackApi, type MyReview } from '../../services/feedbackApi';

interface RateVisitModalProps {
  open: boolean;
  appointmentId: number | null;
  doctorName: string;
  existing: MyReview | null;
  onClose: () => void;
  onSaved: () => void;
}

export function RateVisitModal({
  open,
  appointmentId,
  doctorName,
  existing,
  onClose,
  onSaved,
}: RateVisitModalProps) {
  const { notify } = useToast();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setRating(existing?.rating ?? 0);
      setComment(existing?.comment_text ?? '');
    }
  }, [open, existing]);

  const handleSave = async () => {
    if (rating < 1) {
      notify('Please choose a rating from 1 to 5 stars.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (existing) {
        await feedbackApi.update(existing.review_id, { rating, comment });
        notify('Review updated.', 'success');
      } else if (appointmentId) {
        await feedbackApi.submit({ appointment_id: appointmentId, rating, comment });
        notify('Thank you for your feedback!', 'success');
      }
      onSaved();
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save your review', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={existing ? 'Edit your review' : 'Rate your visit'}
      subtitle={`Dr. ${doctorName}`}
      onClose={onClose}
      maxWidth="md"
    >
      <div className="space-y-4">
        <div>
          <p className="mb-1 text-sm font-medium text-slate-700">Your rating</p>
          <StarRating value={rating} onChange={setRating} />
        </div>
        <div>
          <label htmlFor="fb-comment" className="mb-1 block text-sm font-medium text-slate-700">
            Comment (optional)
          </label>
          <textarea
            id="fb-comment"
            value={comment}
            onChange={(e) => setComment(e.target.value.slice(0, 1000))}
            rows={4}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
            placeholder="How was your consultation?"
          />
          <p className="mt-0.5 text-right text-[11px] text-slate-400">{comment.length}/1000</p>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-md bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {saving ? 'Saving…' : existing ? 'Update review' : 'Submit review'}
          </button>
        </div>
      </div>
    </Modal>
  );
}