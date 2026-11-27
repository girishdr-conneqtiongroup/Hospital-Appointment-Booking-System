import { getSelectedBackendMode, getStoredSessionToken } from './apiClient';
import { normalizeOrdsError } from '../utils/rules';

export interface DoctorRating {
  doctor_id: number;
  first_name?: string;
  last_name?: string;
  specialization?: string;
  review_count: number;
  avg_rating: number;
}

export interface MyReview {
  review_id: number;
  appointment_id: number;
  doctor_id: number;
  doctor_name?: string;
  rating: number;
  comment_text?: string | null;
  is_visible: 'Y' | 'N';
  created_on?: string;
  updated_on?: string | null;
}

export interface DoctorReview {
  review_id: number;
  appointment_id: number;
  rating: number;
  comment_text?: string | null;
  patient_name?: string;
  created_on?: string;
}

export interface AdminReview {
  review_id: number;
  appointment_id: number;
  patient_id: number;
  patient_name?: string;
  doctor_id: number;
  doctor_name?: string;
  rating: number;
  comment_text?: string | null;
  is_visible: 'Y' | 'N';
  created_on?: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredSessionToken();
  const res = await fetch(`/api/feedback/${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'X-Backend-Mode': getSelectedBackendMode(),
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }
  const status = String((parsed as { status?: string })?.status || '').toLowerCase();
  if (!res.ok || status === 'error') {
    throw new Error(normalizeOrdsError(parsed, `Request failed (${res.status})`));
  }
  return parsed as T;
}

export const feedbackApi = {
  async doctorRatings(): Promise<DoctorRating[]> {
    return (await call<{ items?: DoctorRating[] }>('doctor-ratings')).items ?? [];
  },
  async doctorReviews(doctorId: number): Promise<DoctorReview[]> {
    return (await call<{ items?: DoctorReview[] }>(`doctors/${doctorId}/reviews`)).items ?? [];
  },
  async myReviews(): Promise<MyReview[]> {
    return (await call<{ items?: MyReview[] }>('my-reviews')).items ?? [];
  },
  async allReviews(): Promise<AdminReview[]> {
    return (await call<{ items?: AdminReview[] }>('reviews')).items ?? [];
  },
  submit(input: { appointment_id: number; rating: number; comment: string }) {
    return call<{ status: string; message?: string; review_id?: number }>('reviews', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  update(reviewId: number, input: { rating: number; comment: string }) {
    return call<{ status: string; message?: string }>(`reviews/${reviewId}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },
  setVisibility(reviewId: number, isVisible: 'Y' | 'N') {
    return call<{ status: string; message?: string }>(`reviews/${reviewId}/visibility`, {
      method: 'POST',
      body: JSON.stringify({ is_visible: isVisible }),
    });
  },
};