// ── Email delivery ──────────────────────────────────────────────────────────
// Sends mail via Resend if RESEND_API_KEY is set. Otherwise (dev / not yet
// configured) it logs the message to the server console so flows can still be
// tested end-to-end. No SDK needed — just Resend's REST API.

const RESEND_API_KEY = process.env.RESEND_API_KEY
const EMAIL_FROM = process.env.EMAIL_FROM || 'EarnOnCampus <onboarding@resend.dev>'

export async function sendEmail({ to, subject, text }) {
  if (!RESEND_API_KEY) {
    console.log('\n──────── EMAIL (no RESEND_API_KEY — logged instead) ────────')
    console.log(`To:      ${to}`)
    console.log(`Subject: ${subject}`)
    console.log(text)
    console.log('────────────────────────────────────────────────────────────\n')
    return { delivered: false, logged: true }
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: EMAIL_FROM, to, subject, text }),
    })
    if (!res.ok) {
      console.error('Resend error:', await res.text())
      return { delivered: false, logged: false }
    }
    return { delivered: true, logged: false }
  } catch (err) {
    console.error('Email send failed:', err.message)
    return { delivered: false, logged: false }
  }
}
