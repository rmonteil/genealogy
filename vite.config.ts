import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Nom de la visionneuse du site familial dans dist/ (lue par le cœur Rust, src-tauri/src/site.rs). */
const SITE_VIEWER = 'site-familial.txt'

/**
 * Site familial : toute l'interface dans un seul fichier HTML (scripts, styles et images inclus).
 * Un navigateur refuse de charger un module JavaScript séparé depuis un fichier local (file://),
 * mais accepte un script écrit dans la page. Le fichier est enregistré en .txt pour que Tauri
 * le garde tel quel (il ajoute sinon ses propres règles de sécurité aux pages HTML).
 */
function singleFile(): Plugin {
  return {
    name: 'site-familial-un-seul-fichier',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['site-familial.html']
      if (!page || page.type !== 'asset') throw new Error('site-familial.html introuvable')
      let html = String(page.source)
      for (const [name, item] of Object.entries(bundle)) {
        const ref = new RegExp(`<(script|link)[^>]*(src|href)="\\.?/?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>(</script>)?`)
        if (item.type === 'chunk') {
          const code = item.code
            // tout est dans le même script : rien à précharger (Vite laisse sinon une marque non remplacée)
            .replace(/__VITE_PRELOAD__[0-9a-f]+/g, 'void 0')
            // « </script » dans le code fermerait la balise trop tôt
            .replace(/<\/(script)/gi, '<\\/$1')
          html = html.replace(ref, () => `<script type="module">${code}</script>`)
          delete bundle[name]
        } else if (name.endsWith('.css')) {
          html = html.replace(ref, () => `<style>${String(item.source)}</style>`)
          delete bundle[name]
        }
      }
      // aucun fichier ne doit rester à côté : le site n'est fait que de ce fichier et des données
      const left = Object.keys(bundle).filter((n) => n !== 'site-familial.html')
      if (left.length) throw new Error(`Fichiers non inclus dans le site familial : ${left.join(', ')}`)
      delete bundle['site-familial.html']
      this.emitFile({ type: 'asset', fileName: SITE_VIEWER, source: html })
    },
  }
}

// https://vite.dev/config/ — réglages conseillés par Tauri (https://v2.tauri.app/start/frontend/vite/)
export default defineConfig(({ mode }) =>
  mode === 'site'
    ? {
        plugins: [react(), singleFile()],
        base: './',
        publicDir: false,
        build: {
          target: ['es2022', 'chrome105', 'safari15', 'firefox110'],
          outDir: 'dist',
          // la visionneuse s'ajoute à côté de l'application, déjà construite
          emptyOutDir: false,
          assetsInlineLimit: () => true,
          cssCodeSplit: false,
          modulePreload: false,
          rolldownOptions: {
            input: 'site-familial.html',
            output: { codeSplitting: false },
          },
        },
      }
    : {
        plugins: [react()],
        clearScreen: false,
        server: {
          port: 5173,
          strictPort: true,
          watch: { ignored: ['**/src-tauri/**'] },
        },
        build: {
          // WebView2 (Windows), WebKit (macOS et Linux)
          target: ['es2022', 'chrome105', 'safari15'],
        },
      },
)
