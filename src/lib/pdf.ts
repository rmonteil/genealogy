// Enregistrement d'un dessin SVG en PDF vectoriel (conversion dans le cœur Rust : src-tauri/src/pdf.rs).
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { safeFileName } from './api'

/**
 * Demande où enregistrer, puis écrit le PDF. La taille de la page est celle du SVG
 * (attributs width/height en points). Renvoie le chemin choisi, ou null si on a annulé.
 */
export async function saveSvgPdf(svg: string, defaultName: string, title = 'Enregistrer le PDF'): Promise<string | null> {
  const dest = await save({
    title,
    defaultPath: `${safeFileName(defaultName)}.pdf`,
    filters: [{ name: 'Document PDF', extensions: ['pdf'] }],
  })
  if (!dest) return null
  try {
    await invoke('save_svg_pdf', { svg, dest })
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
  return dest
}

/** Ouvre un PDF enregistré avec le lecteur habituel de l'ordinateur. */
export async function openPdf(path: string): Promise<void> {
  try {
    await invoke('open_pdf', { path })
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
}
