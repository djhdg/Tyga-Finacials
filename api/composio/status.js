import { getComposio, composioConfigured } from '../../lib/composio.js';
import { verifyFirebaseUser } from '../../lib/verify-firebase-user.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  try {
    const user = await verifyFirebaseUser(req);
    if (!composioConfigured()) return res.status(503).json({ ok: false, error: 'Composio is not configured on the server.' });
    const session = await getComposio().sessions.create(user.uid, { toolkits: ['gmail'] });
    const result = await session.toolkits({ toolkits: ['gmail'] });
    const item = result.items && result.items[0];
    return res.status(200).json({
      ok: true,
      toolkit: 'gmail',
      connected: Boolean(item && item.connection && item.connection.isActive),
      status: item && item.connection && item.connection.connectedAccount
        ? item.connection.connectedAccount.status
        : 'NOT_CONNECTED'
    });
  } catch (error) {
    const code = error.statusCode || 500;
    return res.status(code).json({ ok: false, error: code === 401 ? error.message : 'Could not read Composio connection status.' });
  }
}
