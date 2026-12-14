import { getComposio, composioConfigured } from '../../lib/composio.js';
import { verifyFirebaseUser } from '../../lib/verify-firebase-user.js';

const ALLOWED_TOOLKITS = new Set(['gmail']);

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  try {
    const user = await verifyFirebaseUser(req);
    const toolkit = String((req.body && req.body.toolkit) || '').toLowerCase();
    if (!ALLOWED_TOOLKITS.has(toolkit)) {
      return res.status(400).json({ ok: false, error: 'This toolkit is not enabled for Tyga yet.' });
    }
    if (!composioConfigured()) return res.status(503).json({ ok: false, error: 'Composio is not configured on the server.' });
    const composio = getComposio();
    const session = await composio.sessions.create(user.uid, {
      toolkits: [toolkit],
      manageConnections: true
    });
    const state = await session.toolkits({ toolkits: [toolkit] });
    const current = state.items && state.items[0];
    if (current && current.connection && current.connection.isActive) {
      return res.status(200).json({ ok: true, connected: true, toolkit });
    }
    const callbackUrl = process.env.APP_URL
      ? new URL('/?composio=connected', process.env.APP_URL).toString()
      : undefined;
    const request = await session.authorize(toolkit, callbackUrl ? { callbackUrl } : undefined);
    if (!request || !request.redirectUrl) {
      return res.status(502).json({ ok: false, error: 'Composio did not return a connection link.' });
    }
    return res.status(200).json({ ok: true, connected: false, toolkit, redirectUrl: request.redirectUrl });
  } catch (error) {
    const status = error.statusCode || 500;
    return res.status(status).json({
      ok: false,
      error: status === 401 ? error.message : 'Could not start the Composio connection. Check server configuration.'
    });
  }
}
