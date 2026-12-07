import { api } from '@/api/client';

/**
 * Interaction events for the learning-to-rank model (POST /events), same as the web app:
 * impressions of the top 5, opening a venue, saving a deal. The search point is rounded to ~100 m.
 */
let ctx = { lat: 0, lon: 0, radius: 800, budget: 1200 };

export function setEventContext(next: typeof ctx) {
  ctx = next;
}

export function track(
  event_type: 'view' | 'click' | 'save' | 'upvote',
  deal: { id: number; venue_id: number; score?: number },
  position: number | null = null,
) {
  api('/events', {
    method: 'POST',
    body: {
      event_type,
      deal_id: deal.id,
      venue_id: deal.venue_id,
      position,
      score: deal.score ?? null,
      lat: +ctx.lat.toFixed(3),
      lon: +ctx.lon.toFixed(3),
      radius: ctx.radius,
      budget: ctx.budget,
    },
  }).catch(() => {});
}
