import { useState, type FormEvent } from 'react'
import Icon from '../components/Icon'
import { supabase } from '../lib/supabase'

type Step = 'start' | 'code'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<Step>('start')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const redirectTo = window.location.origin + '/'

  async function google() {
    setError(null)
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
    if (error) setError(error.message)
  }

  async function sendEmail(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
    })
    setBusy(false)
    if (error) setError(traduire(error.message))
    else setStep('code')
  }

  async function verifyCode(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'email' })
    setBusy(false)
    if (error) setError('Ce code ne fonctionne pas. Vérifiez-le ou demandez un nouvel e-mail.')
  }

  return (
    <main className="login">
      <div className="login-card">
        <div className="app-logo" aria-hidden>
          <Icon name="tree" size={40} />
        </div>
        <h1 className="headline">Notre arbre de famille</h1>
        <p className="supporting-text">Retrouvez vos ancêtres, vos photos et les papiers de famille, au même endroit.</p>

        {step === 'start' && (
          <>
            <button className="big" onClick={google}>
              <GoogleIcon /> Se connecter avec Google
            </button>
            <div className="or"><span>ou</span></div>
            <form onSubmit={sendEmail} className="stack">
              <label className="field">
                <span>Votre adresse e-mail</span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="prenom.nom@exemple.fr"
                />
              </label>
              <button className="primary big" disabled={busy}>
                {busy ? 'Envoi…' : 'Recevoir un e-mail de connexion'}
              </button>
            </form>
          </>
        )}

        {step === 'code' && (
          <div className="stack">
            <div className="notice">
              <Icon name="mail" />
              <div>
              <strong>Un e-mail vient de vous être envoyé</strong>
              <p>
                Ouvrez-le et cliquez sur le bouton <em>« Me connecter »</em>.<br />
                Vous pouvez aussi recopier ici le code à 6 chiffres qu’il contient.
              </p>
              </div>
            </div>
            <form onSubmit={verifyCode} className="stack">
              <label className="field">
                <span>Code reçu par e-mail</span>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  maxLength={10}
                />
              </label>
              <button className="primary big" disabled={busy || code.replace(/\s/g, '').length < 6}>
                Valider le code
              </button>
            </form>
            <button className="text" onClick={() => { setStep('start'); setCode('') }}>
              Changer d’adresse ou renvoyer l’e-mail
            </button>
          </div>
        )}

        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </main>
  )
}

function traduire(msg: string) {
  if (/rate limit|security purposes/i.test(msg)) return 'Trop de demandes. Patientez une minute avant de réessayer.'
  if (/invalid/i.test(msg)) return 'Cette adresse e-mail ne semble pas valide.'
  return msg
}

function GoogleIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
