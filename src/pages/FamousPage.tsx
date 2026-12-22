import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import TopAppBar from '../components/TopAppBar'
import { useUi } from '../components/ui'
import { openWikipedia } from '../lib/api'
import { fullName, lifeSpan } from '../lib/family'
import { personTarget } from '../lib/personShortcuts'
import { useTree } from '../lib/TreeContext'
import type { Person } from '../lib/types'

/** Année (approximative) de naissance pour classer de la plus ancienne à la plus récente. */
const birthYear = (p: Person) => Number(/\d{4}/.exec(p.birth_date)?.[0] ?? 99999)

/** Toutes les personnes de l'arbre qui ont une page Wikipédia, d'un seul coup d'œil. */
export default function FamousPage() {
  const { data } = useTree()
  const { snackbar } = useUi()
  const navigate = useNavigate()
  const treeUrl = `/arbre/${data.tree.id}`

  const famous = useMemo(
    () =>
      data.persons
        .filter((p) => p.wikipedia_url.trim())
        .sort((a, b) => birthYear(a) - birthYear(b) || fullName(a).localeCompare(fullName(b), 'fr')),
    [data.persons],
  )

  async function showWiki(url: string) {
    try {
      await openWikipedia(url)
    } catch (err) {
      snackbar((err as Error).message)
    }
  }

  return (
    <>
      <TopAppBar title="Personnes connues" backTo={`${treeUrl}/decouvrir`} />
      <main className="page">
        {famous.length === 0 ? (
          <div className="empty-state">
            <Icon name="star" size={48} />
            <h2>Aucune personne connue pour le moment</h2>
            <p>
              Si quelqu’un de la famille a une page Wikipédia, ouvrez sa fiche, cliquez sur « Modifier » et collez l’adresse
              de la page dans « Page Wikipédia ». Cette personne apparaîtra ici.
            </p>
          </div>
        ) : (
          <>
            <p className="supporting-text" style={{ padding: '0 var(--gutter)' }}>
              {famous.length === 1
                ? 'Une personne de l’arbre a une page Wikipédia.'
                : `${famous.length} personnes de l’arbre ont une page Wikipédia, de la plus ancienne à la plus récente.`}
            </p>
            <ul className="famous-list">
              {famous.map((p) => (
                <li key={p.id} className="famous-item" {...personTarget(p.id)}>
                  <button className="list-item" onClick={() => navigate(`${treeUrl}/personne/${p.id}`)} title="Ouvrir la fiche">
                    <Avatar person={p} size={64} />
                    <span className="text">
                      <span className="headline">{fullName(p)}</span>
                      {lifeSpan(p) && <span className="supporting">{lifeSpan(p)}</span>}
                      {p.occupation && <span className="supporting">{p.occupation}</span>}
                    </span>
                  </button>
                  <div className="famous-actions">
                    <button className="tonal" onClick={() => showWiki(p.wikipedia_url)}>
                      <Icon name="public" />
                      Wikipédia
                      <Icon name="open" size={18} />
                    </button>
                    <button className="text" onClick={() => navigate(`${treeUrl}?p=${p.id}`)}>
                      <Icon name="tree" />
                      Voir dans l’arbre
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  )
}
