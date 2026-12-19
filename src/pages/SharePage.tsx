import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { cancelInvitation, deleteTree, inviteMember, listMembers, removeMember, renameTree, updateMemberRole } from '../lib/api'
import { useTree } from '../lib/TreeContext'
import type { TreeInvitation, TreeMember } from '../lib/types'

const roleLabels = { owner: 'Propriétaire', editor: 'Peut modifier', viewer: 'Peut seulement regarder' }

export default function SharePage() {
  const { data, reload } = useTree()
  const { session } = useAuth()
  const navigate = useNavigate()
  const isOwner = data.role === 'owner'
  const [members, setMembers] = useState<TreeMember[]>([])
  const [invitations, setInvitations] = useState<TreeInvitation[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'editor' | 'viewer'>('viewer')
  const [name, setName] = useState(data.tree.name)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const r = await listMembers(data.tree.id)
    setMembers(r.members)
    setInvitations(r.invitations)
  }, [data.tree.id])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function invite(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setMsg(null)
    try {
      await inviteMember(data.tree.id, email, role)
      setMsg(`Invitation enregistrée. Dites à cette personne d’aller sur ${window.location.origin} et de se connecter avec ${email.trim().toLowerCase()} : l’arbre apparaîtra automatiquement.`)
      setEmail('')
      await refresh()
    } catch (err) {
      setError(/duplicate/i.test((err as Error).message) ? 'Cette adresse est déjà invitée.' : (err as Error).message)
    }
  }

  return (
    <div className="page narrow">
      <h1>Partager l’arbre avec la famille</h1>

      {isOwner && (
        <section className="card">
          <h2>Inviter quelqu’un</h2>
          <form onSubmit={invite} className="stack">
            <label className="field">
              <span>Son adresse e-mail</span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <fieldset className="sex-choice">
              <legend>Cette personne…</legend>
              <label className={role === 'viewer' ? 'chip chip-on' : 'chip'}>
                <input type="radio" checked={role === 'viewer'} onChange={() => setRole('viewer')} /> peut seulement regarder
              </label>
              <label className={role === 'editor' ? 'chip chip-on' : 'chip'}>
                <input type="radio" checked={role === 'editor'} onChange={() => setRole('editor')} /> peut aussi ajouter et modifier
              </label>
            </fieldset>
            <button className="btn btn-primary">Inviter</button>
          </form>
          {msg && <p className="notice">{msg}</p>}
          {error && <p className="error">{error}</p>}
        </section>
      )}

      <section className="card">
        <h2>Personnes ayant accès</h2>
        <ul className="member-list">
          {members.map((m) => (
            <li key={m.user_id}>
              <span>
                <strong>{m.email ?? 'Membre'}</strong>
                {m.user_id === session?.user.id && ' (vous)'}
              </span>
              {isOwner && m.role !== 'owner' ? (
                <span className="row">
                  <select value={m.role} onChange={async (e) => { await updateMemberRole(data.tree.id, m.user_id, e.target.value as 'editor' | 'viewer'); await refresh() }}>
                    <option value="viewer">{roleLabels.viewer}</option>
                    <option value="editor">{roleLabels.editor}</option>
                  </select>
                  <button className="btn btn-ghost" onClick={async () => { if (confirm(`Retirer l’accès de ${m.email} ?`)) { await removeMember(data.tree.id, m.user_id); await refresh() } }}>Retirer</button>
                </span>
              ) : (
                <span className="muted">{roleLabels[m.role]}</span>
              )}
            </li>
          ))}
          {invitations.map((i) => (
            <li key={i.id}>
              <span>
                <strong>{i.email}</strong> <span className="muted">— invitation en attente</span>
              </span>
              <span className="row">
                <span className="muted">{roleLabels[i.role]}</span>
                <button className="btn btn-ghost" onClick={async () => { await cancelInvitation(i.id); await refresh() }}>Annuler</button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {isOwner && (
        <section className="card">
          <h2>Réglages de l’arbre</h2>
          <form className="inline-add" onSubmit={async (e) => { e.preventDefault(); await renameTree(data.tree.id, name); await reload() }}>
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom de l’arbre" />
            <button className="btn">Renommer</button>
          </form>
          <details className="danger-zone">
            <summary>Supprimer l’arbre…</summary>
            <p>Toutes les personnes et tous les documents de cet arbre seront définitivement effacés.</p>
            <button
              className="btn btn-danger"
              onClick={async () => {
                const typed = prompt(`Pour confirmer, tapez le nom de l’arbre : ${data.tree.name}`)
                if (typed?.trim() !== data.tree.name.trim()) return
                await deleteTree(data.tree.id)
                navigate('/')
              }}
            >
              Supprimer définitivement
            </button>
          </details>
        </section>
      )}
    </div>
  )
}
