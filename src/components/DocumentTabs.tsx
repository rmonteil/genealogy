import { useNavigate } from 'react-router-dom'
import { useTree } from '../lib/TreeContext'
import { Tabs } from './Choices'

/** Documents et sources : les deux moitiés d'un même onglet, on passe de l'une à l'autre d'un appui. */
export default function DocumentTabs({ value }: { value: 'documents' | 'sources' }) {
  const { data } = useTree()
  const navigate = useNavigate()
  return (
    <Tabs
      label="Documents ou sources"
      value={value}
      onChange={(v) => v !== value && navigate(`/arbre/${data.tree.id}/${v}`, { replace: true })}
      options={[
        { value: 'documents', label: 'Documents', title: 'Photos, actes, lettres' },
        { value: 'sources', label: 'Sources', title: 'Registres, recensements, arbres en ligne… cités sur les fiches' },
      ]}
    />
  )
}
