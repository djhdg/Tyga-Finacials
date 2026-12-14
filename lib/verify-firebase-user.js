const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyD_WcsV7Gpe-tVmsuwyXIIOCw37WP3fDFE';

export async function verifyFirebaseUser(req) {
  const header = req.headers && (req.headers.authorization || req.headers.Authorization);
  const match = typeof header === 'string' && header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    const error = new Error('Authentication required');
    error.statusCode = 401;
    throw error;
  }
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: match[1] })
  });
  if (!response.ok) {
    const error = new Error('Invalid or expired Firebase session');
    error.statusCode = 401;
    throw error;
  }
  const payload = await response.json();
  const user = payload.users && payload.users[0];
  if (!user || !user.localId) {
    const error = new Error('Invalid Firebase identity');
    error.statusCode = 401;
    throw error;
  }
  return { uid: user.localId, email: user.email || null };
}
