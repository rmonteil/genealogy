// Enregistrement de dessins SVG en PDF vectoriel, une page par dessin (conversion dans le cœur Rust : src-tauri/src/pdf.rs).
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { safeFileName } from './api'

async function call(cmd: string, args: Record<string, unknown>): Promise<void> {
  try {
    await invoke(cmd, args)
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message ?? String(e))
  }
}

/**
 * Demande où enregistrer, puis écrit le PDF. La taille de chaque page est celle de son SVG
 * (attributs width/height en points). Renvoie le chemin choisi, ou null si on a annulé.
 */
export async function saveSvgPdf(svgs: string[], defaultName: string, title = 'Enregistrer le PDF'): Promise<string | null> {
  const dest = await save({
    title,
    defaultPath: `${safeFileName(defaultName)}.pdf`,
    filters: [{ name: 'Document PDF', extensions: ['pdf'] }],
  })
  if (!dest) return null
  await call('save_svg_pdf', { svgs, dest })
  return dest
}

/** Sur téléphone : ouvre le menu « Partager » avec le PDF (imprimante, e-mail, messages…). */
export async function shareSvgPdf(svgs: string[], name: string): Promise<void> {
  await call('share_svg_pdf', { svgs, file_name: `${safeFileName(name)}.pdf` })
}

/** Ouvre un PDF enregistré avec le lecteur habituel de l'ordinateur. */
export async function openPdf(path: string): Promise<void> {
  await call('open_pdf', { path })
}
