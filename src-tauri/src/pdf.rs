//! Conversion SVG → PDF vectoriel (impression de l'arbre en grand format, rapports).
//! Le texte est intégré avec les polices de l'ordinateur ; la taille de la page est celle du SVG
//! (attributs `width`/`height` en points : 1 pt = 1/72 de pouce).

use crate::db::Res;
use pdf_writer::{Content, Finish, Name, Pdf, Rect, Ref};
use std::collections::HashMap;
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

/// Des dessins SVG → un PDF, une page par dessin.
pub fn svgs_to_pdf(svgs: &[String]) -> Res<Vec<u8>> {
    if svgs.is_empty() {
        return Err("Il n’y a rien à imprimer.".into());
    }
    let options = usvg::Options { fontdb: fonts(), ..usvg::Options::default() };
    let (catalog, pages) = (Ref::new(1), Ref::new(2));
    let mut next = Ref::new(3);
    let mut pdf = Pdf::new();
    let mut kids = Vec::with_capacity(svgs.len());
    pdf.catalog(catalog).pages(pages);
    for svg in svgs {
        let tree = usvg::Tree::from_str(svg, &options).map_err(|e| format!("Dessin illisible : {e}"))?;
        let (chunk, drawing) = svg2pdf::to_chunk(&tree, svg2pdf::ConversionOptions::default())
            .map_err(|e| format!("Impossible de créer le PDF : {e}"))?;
        // chaque dessin numérote ses objets à partir de 1 : on les décale pour les réunir
        let mut renumbered = HashMap::new();
        let chunk = chunk.renumber(|old| *renumbered.entry(old).or_insert_with(|| next.bump()));
        let drawing = renumbered[&drawing];

        let (page, content) = (next.bump(), next.bump());
        let (w, h) = (tree.size().width(), tree.size().height());
        let name = Name(b"D");
        let mut p = pdf.page(page);
        p.media_box(Rect::new(0.0, 0.0, w, h)).parent(pages).contents(content);
        p.resources().x_objects().pair(name, drawing);
        p.finish();
        // le dessin occupe un carré de 1 × 1 : on l'étire à la taille de la page
        let mut c = Content::new();
        c.transform([w, 0.0, 0.0, h, 0.0, 0.0]).x_object(name);
        pdf.stream(content, &c.finish());
        pdf.extend(&chunk);
        kids.push(page);
    }
    let count = i32::try_from(kids.len()).map_err(|_| "Trop de feuilles.")?;
    pdf.pages(pages).kids(kids).count(count);
    Ok(pdf.finish())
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
        let pdf = svgs_to_pdf(&[svg.to_string()]).unwrap();
        assert!(pdf.starts_with(b"%PDF-"));
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/MediaBox [0 0 1190.55 841.89]"), "taille A3 paysage");
    }

    #[test]
    fn refuse_un_svg_invalide() {
        assert!(svgs_to_pdf(&["<pas du svg".to_string()]).is_err());
        assert!(svgs_to_pdf(&[]).is_err());
    }

    #[test]
    fn une_page_par_feuille() {
        let sheet = |w: u32, h: u32, name: &str| {
            format!(r##"<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}"><rect width="50" height="50" fill="#d6e3ff"/><text x="20" y="60" font-size="20">{name}</text></svg>"##)
        };
        let pdf = svgs_to_pdf(&[sheet(595, 842, "Un"), sheet(842, 595, "Deux")]).unwrap();
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/Count 2"));
        assert!(text.contains("/MediaBox [0 0 595 842]") && text.contains("/MediaBox [0 0 842 595]"));
        // aucun numéro d'objet en double : chaque page garde son dessin et ses polices
        let ids: Vec<&str> = text.lines().filter_map(|l| l.strip_suffix(" 0 obj")).collect();
        let unique: std::collections::HashSet<_> = ids.iter().collect();
        assert_eq!(ids.len(), unique.len());
    }
}
