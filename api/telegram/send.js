import { verifyFirebaseUser } from '../../lib/verify-firebase-user.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  try {
    await verifyFirebaseUser(req);
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) return res.status(503).json({ ok: false, error: 'Telegram bot is not configured on the server.' });

    const chatId = String((req.body && req.body.chatId) || '').trim();
    const message = String((req.body && req.body.text) || '').trim();
    if (!chatId || chatId.length > 128 || !/^-?\d+$/.test(chatId)) {
      return res.status(400).json({ ok: false, error: 'Enter a valid Telegram chat ID.' });
    }
    if (!message || message.length > 4000) {
      return res.status(400).json({ ok: false, error: 'Message must contain 1–4000 characters.' });
    }

    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: message, disable_web_page_preview: true })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      return res.status(502).json({ ok: false, error: 'Telegram rejected the message. Check the bot configuration and chat ID.' });
    }
    return res.status(200).json({ ok: true, messageId: result.result && result.result.message_id });
  } catch (error) {
    const status = error.statusCode || 500;
    return res.status(status).json({ ok: false, error: status === 401 ? error.message : 'Telegram notification failed.' });
  }
}
