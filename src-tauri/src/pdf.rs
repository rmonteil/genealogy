//! Conversion SVG → PDF vectoriel (impression de l'arbre en grand format, rapports).
//! Le texte est intégré avec les polices de l'ordinateur ; la taille de la page est celle du SVG
//! (attributs `width`/`height` en points : 1 pt = 1/72 de pouce).

use crate::db::Res;
use std::sync::{Arc, OnceLock};
use svg2pdf::usvg;

fn fonts() -> Arc<usvg::fontdb::Database> {
    static FONTS: OnceLock<Arc<usvg::fontdb::Database>> = OnceLock::new();
    FONTS
        .get_or_init(|| {
            let mut db = usvg::fontdb::Database::new();
            db.load_system_fonts();
            Arc::new(db)
        })
        .clone()
}

/// Un document SVG complet → un PDF d'une page.
pub fn svg_to_pdf(svg: &str) -> Res<Vec<u8>> {
    let options = usvg::Options { fontdb: fonts(), ..usvg::Options::default() };
    let tree = usvg::Tree::from_str(svg, &options).map_err(|e| format!("Dessin illisible : {e}"))?;
    svg2pdf::to_pdf(&tree, svg2pdf::ConversionOptions::default(), svg2pdf::PageOptions::default())
        .map_err(|e| format!("Impossible de créer le PDF : {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn produit_un_pdf_a_la_taille_du_svg() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="1190.55" height="841.89" viewBox="0 0 1190.55 841.89">
            <rect x="10" y="10" width="200" height="100" rx="12" fill="#d6e3ff" stroke="#4a6fa5"/>
            <text x="20" y="60" font-size="20" font-family="sans-serif">Jean Monteil</text>
        </svg>"##;
        let pdf = svg_to_pdf(svg).unwrap();
        assert!(pdf.starts_with(b"%PDF-"));
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/MediaBox [0 0 1190.55 841.89]"), "taille A3 paysage");
    }

    #[test]
    fn refuse_un_svg_invalide() {
        assert!(svg_to_pdf("<pas du svg").is_err());
    }
}
