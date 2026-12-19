import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { cancelInvitation, deleteTree, inviteMember, listMembers, removeMember, renameTree, updateMemberRole } from '../lib/api'
import { useTree } from '../lib/TreeContext'
import type { TreeInvitation, TreeMember } from '../lib/types'

const roleLabels = { owner: 'Propriétaire', editor: 'Peut modifier', viewer: 'Peut seulement regarder' }

export default function SharePage() {
  const { data, reload } = useTree()
  const { session } = useAuth()
  const { confirm, snackbar } = useUi()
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
      setMsg(`Dites à cette personne d’aller sur ${window.location.host} et de se connecter avec ${email.trim().toLowerCase()} : l’arbre apparaîtra automatiquement.`)
      setEmail('')
      await refresh()
    } catch (err) {
      setError(/duplicate/i.test((err as Error).message) ? 'Cette adresse est déjà invitée.' : (err as Error).message)
    }
  }

  return (
    <>
      <TopAppBar title="Partager l’arbre" />
      <main className="page narrow">
        {isOwner && (
          <>
            <h2 className="section-title">Inviter quelqu’un de la famille</h2>
            <form onSubmit={invite} className="settings-block stretch">
              <label className="field">
                <span>Son adresse e-mail</span>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
              </label>
              <div className="segmented" role="radiogroup" aria-label="Droits">
                {(['viewer', 'editor'] as const).map((r) => (
                  <button type="button" key={r} role="radio" aria-checked={role === r} className={role === r ? 'on' : ''} onClick={() => setRole(r)}>
                    {role === r && <Icon name="check" size={18} />}
                    {r === 'viewer' ? 'Regarder seulement' : 'Regarder et modifier'}
                  </button>
                ))}
              </div>
              <button className="primary">
                <Icon name="person-add" />
                Inviter
              </button>
              {msg && (
                <div className="banner">
                  <Icon name="info" />
                  <p>Invitation enregistrée. {msg}</p>
                </div>
              )}
              {error && <p className="error-text">{error}</p>}
            </form>
          </>
        )}

        <h2 className="section-title">Personnes ayant accès</h2>
        <ul className="list">
          {members.map((m) => (
            <li key={m.user_id} className="relative-row">
              <div className="list-item">
                <span className="list-icon"><Icon name="person" /></span>
                <span className="text">
                  <span className="headline">
                    {m.email ?? 'Membre'}
                    {m.user_id === session?.user.id && ' (vous)'}
                  </span>
                  {!(isOwner && m.role !== 'owner') && <span className="supporting">{roleLabels[m.role]}</span>}
                </span>
                {isOwner && m.role !== 'owner' && (
                  <select
                    aria-label={`Droits de ${m.email}`}
                    value={m.role}
                    onChange={async (e) => {
                      await updateMemberRole(data.tree.id, m.user_id, e.target.value as 'editor' | 'viewer')
                      await refresh()
                    }}
                  >
                    <option value="viewer">{roleLabels.viewer}</option>
                    <option value="editor">{roleLabels.editor}</option>
                  </select>
                )}
              </div>
              {isOwner && m.role !== 'owner' && (
                <button
                  className="icon-button"
                  aria-label={`Retirer l’accès de ${m.email}`}
                  title="Retirer l’accès"
                  onClick={async () => {
                    if (!(await confirm({ title: 'Retirer l’accès ?', text: `${m.email} ne verra plus cet arbre.`, confirmLabel: 'Retirer', danger: true }))) return
                    await removeMember(data.tree.id, m.user_id)
                    await refresh()
                  }}
                >
                  <Icon name="close" />
                </button>
              )}
            </li>
          ))}
          {invitations.map((i) => (
            <li key={i.id} className="relative-row">
              <div className="list-item">
                <span className="list-icon"><Icon name="mail" /></span>
                <span className="text">
                  <span className="headline">{i.email}</span>
                  <span className="supporting">Invitation en attente · {roleLabels[i.role]}</span>
                </span>
              </div>
              <button
                className="icon-button"
                aria-label={`Annuler l’invitation de ${i.email}`}
                title="Annuler l’invitation"
                onClick={async () => {
                  await cancelInvitation(i.id)
                  await refresh()
                  snackbar('Invitation annulée.')
                }}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>

        {isOwner && (
          <>
            <h2 className="section-title">Arbre</h2>
            <div className="settings-block stretch">
              <form
                className="inline-form"
                onSubmit={async (e) => {
                  e.preventDefault()
                  await renameTree(data.tree.id, name)
                  await reload()
                  snackbar('Arbre renommé.')
                }}
              >
                <label className="field">
                  <span>Nom de l’arbre</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <button disabled={!name.trim() || name === data.tree.name}>Renommer</button>
              </form>
              <button
                className="danger"
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Supprimer l’arbre ?',
                    text: 'Toutes les personnes et tous les documents de cet arbre seront définitivement effacés, pour toute la famille.',
                    confirmLabel: 'Supprimer',
                    danger: true,
                    typeToConfirm: data.tree.name,
                  })
                  if (!ok) return
                  await deleteTree(data.tree.id)
                  navigate('/')
                }}
              >
                <Icon name="delete" />
                Supprimer l’arbre
              </button>
            </div>
          </>
        )}
      </main>
    </>
  )
}
