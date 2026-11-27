import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRoutingDecision } from './backendRouter.ts';

const base = {
  mode: 'HYBRID' as const,
  oicConfigured: true,
  ordsBaseUrl: 'https://ords.example/girish_opd_api/v1',
  oicBaseUrl: 'https://oic.example/ic/api/integration/v1/flows/rest',
};

test('feedback reads go to ORDS', () => {
  const d = resolveRoutingDecision({ ...base, method: 'GET', endpoint: 'feedback/doctor-ratings' });
  assert.equal(d.servedBy, 'ORDS');
  assert.equal(d.url, 'https://ords.example/girish_opd_api/v1/feedback/doctor-ratings');
});

test('feedback writes go to HOSPITAL_FEEDBACK_API', () => {
  const post = resolveRoutingDecision({ ...base, method: 'POST', endpoint: 'feedback/reviews' });
  assert.equal(post.integrationName, 'HOSPITAL_FEEDBACK_API');
  assert.ok(post.url.endsWith('/HOSPITAL_FEEDBACK_API/1.0/reviews'));

  const put = resolveRoutingDecision({ ...base, method: 'PUT', endpoint: 'feedback/reviews/7' });
  assert.ok(put.url.endsWith('/HOSPITAL_FEEDBACK_API/1.0/reviews/7'));

  const vis = resolveRoutingDecision({ ...base, method: 'POST', endpoint: 'feedback/reviews/7/visibility' });
  assert.ok(vis.url.endsWith('/HOSPITAL_FEEDBACK_API/1.0/reviews/7/visibility'));
});

test('existing routes are unchanged', () => {
  const appt = resolveRoutingDecision({ ...base, method: 'POST', endpoint: 'appointments' });
  assert.equal(appt.integrationName, 'CAREPULS_BOOK_APPOINTM_MAIN');
  const doc = resolveRoutingDecision({ ...base, method: 'PUT', endpoint: 'doctors/3' });
  assert.equal(doc.integrationName, 'HOSPITAL_MASTER_DATA_API');
  const login = resolveRoutingDecision({ ...base, method: 'POST', endpoint: 'auth/login' });
  assert.equal(login.integrationName, 'HOSPITAL_PATIENT_AUTH_API');
});