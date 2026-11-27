import type { Express, NextFunction, Request, Response } from 'express';
import type { AuthUser } from '../src/types/opd.ts';

/**
 * Doctor ratings & patient feedback routes (NEW, isolated).
 *   Reads  -> ORDS  feedback/*            (GET, handled by the router)
 *   Writes -> OIC   HOSPITAL_FEEDBACK_API (POST/PUT, handled by the router)
 * Nothing here changes an existing route. Everything lives under /api/feedback.
 */
export interface FeedbackRouteDeps {
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  fetchOrdsJson: <T>(endpoint: string, init?: RequestInit) => Promise<T>;
  fetchOrdsItems: <T>(endpoint: string) => Promise<T[]>;
  isAdmin: (user: AuthUser) => boolean;
}

type AuthedRequest = Request & { authUser: AuthUser };

function sendError(res: Response, err: unknown): void {
  const e = err as Error & { statusCode?: number };
  const code = e.statusCode && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
  res.status(code).json({ status: 'error', message: e.message || 'Feedback request failed' });
}

function toPositiveInt(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function registerFeedbackRoutes(app: Express, deps: FeedbackRouteDeps): void {
  const { requireAuth, fetchOrdsJson, fetchOrdsItems, isAdmin } = deps;
  const userOf = (req: Request) => (req as AuthedRequest).authUser;

  // ---- reads (ORDS) ----------------------------------------------------
  app.get('/api/feedback/doctor-ratings', requireAuth, async (_req, res) => {
    try {
      res.json({ status: 'success', items: await fetchOrdsItems('feedback/doctor-ratings') });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get('/api/feedback/doctors/:id/rating', requireAuth, async (req, res) => {
    const doctorId = toPositiveInt(req.params.id);
    if (!doctorId) {
      res.status(400).json({ status: 'error', message: 'Invalid doctor ID.' });
      return;
    }
    try {
      const items = await fetchOrdsItems<Record<string, unknown>>(`feedback/doctors/${doctorId}/rating`);
      res.json({ status: 'success', item: items[0] ?? null });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get('/api/feedback/doctors/:id/reviews', requireAuth, async (req, res) => {
    const doctorId = toPositiveInt(req.params.id);
    if (!doctorId) {
      res.status(400).json({ status: 'error', message: 'Invalid doctor ID.' });
      return;
    }
    try {
      res.json({ status: 'success', items: await fetchOrdsItems(`feedback/doctors/${doctorId}/reviews`) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get('/api/feedback/my-reviews', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'PATIENT' || !user.patient_id) {
      res.status(403).json({ status: 'error', message: 'Only patients have reviews.' });
      return;
    }
    try {
      res.json({ status: 'success', items: await fetchOrdsItems(`feedback/patients/${user.patient_id}/reviews`) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get('/api/feedback/reviews', requireAuth, async (req, res) => {
    if (!isAdmin(userOf(req))) {
      res.status(403).json({ status: 'error', message: 'Admin access required.' });
      return;
    }
    try {
      res.json({ status: 'success', items: await fetchOrdsItems('feedback/reviews') });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---- writes (OIC: HOSPITAL_FEEDBACK_API) -----------------------------
  // The patient id always comes from the logged-in session, never from the body.
  app.post('/api/feedback/reviews', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'PATIENT' || !user.patient_id) {
      res.status(403).json({ status: 'error', message: 'Only patients can submit reviews.' });
      return;
    }
    const appointmentId = toPositiveInt(req.body?.appointment_id);
    const rating = Number(req.body?.rating);
    if (!appointmentId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ status: 'error', message: 'appointment_id and a rating from 1 to 5 are required.' });
      return;
    }
    const comment = String(req.body?.comment ?? '').trim().slice(0, 1000);
    try {
      const data = await fetchOrdsJson<Record<string, unknown>>('feedback/reviews', {
        method: 'POST',
        body: JSON.stringify({
          appointment_id: appointmentId,
          patient_id: user.patient_id,
          rating,
          comment,
        }),
      });
      res.status(201).json(data);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.put('/api/feedback/reviews/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    const reviewId = toPositiveInt(req.params.id);
    if (user.role !== 'PATIENT' || !user.patient_id) {
      res.status(403).json({ status: 'error', message: 'Only patients can edit reviews.' });
      return;
    }
    const rating = Number(req.body?.rating);
    if (!reviewId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ status: 'error', message: 'A valid review ID and a rating from 1 to 5 are required.' });
      return;
    }
    const comment = String(req.body?.comment ?? '').trim().slice(0, 1000);
    try {
      const data = await fetchOrdsJson<Record<string, unknown>>(`feedback/reviews/${reviewId}`, {
        method: 'PUT',
        body: JSON.stringify({ patient_id: user.patient_id, rating, comment }),
      });
      res.json(data);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post('/api/feedback/reviews/:id/visibility', requireAuth, async (req, res) => {
    if (!isAdmin(userOf(req))) {
      res.status(403).json({ status: 'error', message: 'Admin access required.' });
      return;
    }
    const reviewId = toPositiveInt(req.params.id);
    const isVisible = String(req.body?.is_visible ?? '').toUpperCase();
    if (!reviewId || (isVisible !== 'Y' && isVisible !== 'N')) {
      res.status(400).json({ status: 'error', message: 'A valid review ID and is_visible (Y or N) are required.' });
      return;
    }
    try {
      const data = await fetchOrdsJson<Record<string, unknown>>(`feedback/reviews/${reviewId}/visibility`, {
        method: 'POST',
        body: JSON.stringify({ is_visible: isVisible }),
      });
      res.json(data);
    } catch (err) {
      sendError(res, err);
    }
  });
}