//! Vignettes des photos et des actes : une petite image par document, faite à la première demande et gardée
//! dans `<données>/vignettes/`. Les listes et les portraits n'ont plus à charger les images entières.
//! Ce dossier n'est qu'un cache : on peut l'effacer, il se refait (et il n'est pas dans la sauvegarde).

use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

/// Tailles proposées à l'interface (plus grand côté, en pixels) : portraits, puis grille des documents.
pub const SIZES: [u32; 2] = [320, 640];
/// En dessous, l'image d'origine est déjà légère : pas de vignette.
const SMALL_FILE: u64 = 60 * 1024;

/// Taille demandée dans l'adresse (`?mini=320`), si elle est connue.
pub fn size_from_query(query: Option<&str>) -> Option<u32> {
    let wanted = query?.split('&').find_map(|kv| kv.strip_prefix("mini="))?.parse().ok()?;
    SIZES.contains(&wanted).then_some(wanted)
}

/// Emplacement de la vignette d'un document (`rel` a déjà été vérifié par `storage::resolve`).
fn cached(dir: &Path, rel: &str, size: u32) -> PathBuf {
    dir.join(format!("{rel}.{size}"))
}

/// La vignette et son type, ou `None` si l'image d'origine convient (petite, ou format non lu ici).
pub fn thumbnail(dir: &Path, rel: &str, original: &Path, size: u32) -> Option<(Vec<u8>, &'static str)> {
    let target = cached(dir, rel, size);
    if let Ok(bytes) = std::fs::read(&target) {
        if let Some(mime) = mime(&bytes) {
            return Some((bytes, mime));
        }
    }
    if std::fs::metadata(original).ok()?.len() <= SMALL_FILE {
        return None;
    }
    // trois images à la fois au plus : ouvrir la grille la première fois ne sature ni la mémoire ni le processeur
    static LANES: [Mutex<()>; 3] = [const { Mutex::new(()) }; 3];
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let turn = NEXT.fetch_add(1, Ordering::Relaxed);
    let lane = LANES[turn % LANES.len()].lock().unwrap_or_else(|e| e.into_inner());
    let bytes = shrink(&std::fs::read(original).ok()?, size)?;
    drop(lane);
    // écrite à côté puis renommée : une vignette à moitié écrite n'est jamais lue.
    // Disque plein ou dossier protégé : la vignette sert quand même, elle sera refaite.
    let tmp = target.with_extension(format!("{size}.{turn}.tmp"));
    if std::fs::create_dir_all(target.parent()?).is_ok() && std::fs::write(&tmp, &bytes).is_ok() {
        let _ = std::fs::rename(&tmp, &target);
    }
    let mime = mime(&bytes)?;
    Some((bytes, mime))
}

fn mime(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xff, 0xd8, ..] => Some("image/jpeg"),
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        _ => None,
    }
}

fn shrink(bytes: &[u8], size: u32) -> Option<Vec<u8>> {
    let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let mut limits = Limits::default();
    limits.max_alloc = Some(512 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().ok()?;
    // photo de téléphone prise debout : le sens est écrit à côté de l'image
    let orientation = decoder.orientation().ok()?;
    let mut img = DynamicImage::from_decoder(decoder).ok()?;
    img = img.thumbnail(size, size);
    img.apply_orientation(orientation);
    let mut out = Cursor::new(Vec::new());
    if img.color().has_alpha() {
        img.to_rgba8().write_to(&mut out, ImageFormat::Png).ok()?;
    } else {
        let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82);
        img.to_rgb8().write_with_encoder(encoder).ok()?;
    }
    Some(out.into_inner())
}

/// Efface les vignettes d'un arbre supprimé.
pub fn forget_tree(dir: &Path, tree_id: &str) {
    if let Some(d) = crate::storage::resolve(dir, tree_id) {
        let _ = std::fs::remove_dir_all(d);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::RgbImage;

    fn noisy_jpeg(w: u32, h: u32) -> Vec<u8> {
        let img = RgbImage::from_fn(w, h, |x, y| image::Rgb([(x * 7 + y) as u8, (x * y) as u8, (y * 13) as u8]));
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Jpeg).unwrap();
        out.into_inner()
    }

    #[test]
    fn taille_demandee() {
        assert_eq!(size_from_query(Some("mini=320")), Some(320));
        assert_eq!(size_from_query(Some("mini=99999")), None);
        assert_eq!(size_from_query(Some("autre=1")), None);
        assert_eq!(size_from_query(None), None);
    }

    #[test]
    fn vignette_faite_une_fois_puis_relue() {
        let tmp = tempfile::tempdir().unwrap();
        let original = tmp.path().join("a.jpg");
        std::fs::write(&original, noisy_jpeg(1600, 800)).unwrap();
        let dir = tmp.path().join("vignettes");
        let (bytes, mime) = thumbnail(&dir, "arbre/a.jpg", &original, 320).unwrap();
        assert_eq!(mime, "image/jpeg");
        let img = image::load_from_memory(&bytes).unwrap();
        assert_eq!((img.width(), img.height()), (320, 160));
        // relue depuis le cache, sans l'original
        std::fs::remove_file(&original).unwrap();
        assert_eq!(thumbnail(&dir, "arbre/a.jpg", &original, 320).unwrap().0, bytes);
        forget_tree(&dir, "arbre");
        assert!(thumbnail(&dir, "arbre/a.jpg", &original, 320).is_none());
    }

    #[test]
    fn image_legere_ou_illisible_servie_telle_quelle() {
        let tmp = tempfile::tempdir().unwrap();
        let small = tmp.path().join("p.jpg");
        std::fs::write(&small, noisy_jpeg(40, 40)).unwrap();
        assert!(thumbnail(tmp.path(), "arbre/p.jpg", &small, 320).is_none());
        let broken = tmp.path().join("b.jpg");
        std::fs::write(&broken, vec![1u8; 100_000]).unwrap();
        assert!(thumbnail(tmp.path(), "arbre/b.jpg", &broken, 320).is_none());
    }
}
