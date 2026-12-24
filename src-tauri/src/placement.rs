//! Place du texte sur l'image d'un acte.
//!
//! Claude donne, pour chaque ligne lue, où elle se trouve sur l'image et où commence et finit
//! chaque mot. Les lignes sont assez justes, les mots beaucoup moins (essais du 24/12/2026 sur
//! quatre écritures, voir docs/LECTURE-ACTES.md). On les vérifie donc ici sur l'encre :
//! - une ligne est recalée sur l'écriture la plus proche ; sans encre dessous, elle n'a pas de place ;
//! - les coupures entre mots sont cherchées deux fois, une fois près de ce que dit Claude, une fois
//!   d'après la longueur des mots seulement. Un mot n'a de place que si les deux donnent la même.
//!
//! Mieux vaut pas de repère qu'un repère faux : l'interface montre alors la ligne entière.

use image::{DynamicImage, GrayImage};
use serde::{Deserialize, Serialize};
use std::ops::Range;

/// Un mot tel que Claude l'a placé : bords gauche et droit, en pixels de l'image montrée.
pub type Span = Option<(f32, f32)>;

/// Une ligne lue, avec sa place annoncée (pixels de l'image montrée à Claude).
#[derive(Clone, Debug, PartialEq)]
pub struct ReadLine {
    pub text: String,
    /// bas des petites lettres au début et à la fin de la ligne, puis hauteur de l'écriture
    pub at: Option<[f32; 5]>,
    /// un par mot de `text` (mots séparés par des espaces)
    pub words: Vec<Span>,
}

/// Place d'une ligne sur l'image d'origine, en fractions de sa largeur et de sa hauteur (0 à 1).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PlacedLine {
    /// x1, y1, x2, y2 : la ligne d'écriture ; puis la hauteur de l'écriture (fraction de la hauteur)
    pub at: [f32; 5],
    /// bords de chaque mot (fractions de la largeur), ou rien si la place n'est pas sûre
    pub words: Vec<Span>,
}

/// Partie de l'image montrée à Claude, en fractions de l'image entière : gauche, haut, largeur, hauteur.
pub type Zone = [f32; 4];
pub const WHOLE: Zone = [0.0, 0.0, 1.0, 1.0];

/// Encre moyenne au-dessous de laquelle il n'y a pas d'écriture sous la ligne annoncée.
const MIN_INK: f32 = 0.06;
/// Encre d'une colonne à partir de laquelle elle porte de l'écriture.
const INKED: f32 = 0.1;
/// Plus de mots que cela : la ligne est mal découpée, inutile de chercher.
const MAX_WORDS: usize = 60;

/// Encre de chaque point (0 à 1) : plus sombre que ce qui l'entoure, quel que soit le fond.
struct Ink {
    w: usize,
    h: usize,
    v: Vec<f32>,
}

impl Ink {
    fn new(img: &GrayImage, radius: usize) -> Ink {
        let (w, h) = (img.width() as usize, img.height() as usize);
        let px = img.as_raw();
        // sommes cumulées (valeurs et carrés) : moyenne et écart autour de chaque point
        let mut sum = vec![0f64; (w + 1) * (h + 1)];
        let mut sq = vec![0f64; (w + 1) * (h + 1)];
        for y in 0..h {
            let (mut a, mut b) = (0f64, 0f64);
            for x in 0..w {
                let p = px[y * w + x] as f64;
                a += p;
                b += p * p;
                sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + a;
                sq[(y + 1) * (w + 1) + x + 1] = sq[y * (w + 1) + x + 1] + b;
            }
        }
        let mut v = vec![0f32; w * h];
        for y in 0..h {
            let (t, b) = (y.saturating_sub(radius), (y + radius + 1).min(h));
            for x in 0..w {
                let (l, r) = (x.saturating_sub(radius), (x + radius + 1).min(w));
                let area = ((b - t) * (r - l)) as f64;
                let get = |s: &[f64]| (s[b * (w + 1) + r] - s[t * (w + 1) + r] - s[b * (w + 1) + l] + s[t * (w + 1) + l]) / area;
                let mean = get(&sum);
                // un papier uni a peu d'écart : ne pas prendre son grain pour de l'encre
                let dev = (get(&sq) - mean * mean).max(36.0).sqrt();
                v[y * w + x] = (((mean - px[y * w + x] as f64) / dev - 0.6).clamp(0.0, 2.0) / 2.0) as f32;
            }
        }
        Ink { w, h, v }
    }

    /// Encre moyenne de chaque colonne de `xs`, dans la bande des petites lettres au-dessus de la ligne.
    fn columns(&self, line: &[f32; 5], xs: Range<usize>) -> Vec<f32> {
        let [x1, y1, x2, y2, h] = *line;
        let slope = (y2 - y1) / (x2 - x1);
        let (up, down) = ((h * 0.55) as i32, (h * 0.1) as i32);
        xs.map(|x| {
            let base = y1 + slope * (x as f32 - x1);
            let total: f32 = (-up..=down)
                .map(|d| {
                    let y = (base + d as f32).round();
                    if y < 0.0 || y >= self.h as f32 { 0.0 } else { self.v[y as usize * self.w + x] }
                })
                .sum();
            total / (up + down + 1) as f32
        })
        .collect()
    }
}

/// Largeur approchée d'un mot écrit à la main, en lettres.
fn letters(word: &str) -> f32 {
    word.chars()
        .filter(|c| !matches!(c, '[' | ']' | '?' | '(' | ')'))
        .map(|c| match c {
            'i' | 'l' | 'j' | 't' | '\'' | '’' | '.' | ',' | ';' | ':' | '1' | '-' => 0.5,
            'm' | 'w' | 'M' | 'W' | 'æ' | 'œ' => 1.5,
            c if c.is_uppercase() => 1.3,
            _ => 1.0,
        })
        .sum::<f32>()
        + 0.9
}

/// Cherche les coupures entre mots les moins chargées d'encre, près des coupures `guess`.
/// `reach` : écart permis ; `near` et `width` : poids de la distance et de la largeur des mots.
fn cuts(cols: &[f32], x0: usize, guess: &[f32], h: f32, reach: f32, near: f32, width: f32) -> Option<Vec<f32>> {
    let last = x0 + cols.len();
    let step = ((h / 25.0) as usize).max(1);
    let places: Vec<Vec<usize>> = guess
        .iter()
        .map(|g| {
            let from = ((g - reach).max(x0 as f32)) as usize;
            let to = ((g + reach).max(0.0) as usize).min(last);
            (from..to).step_by(step).collect()
        })
        .collect();
    if places.iter().any(Vec::is_empty) {
        return None;
    }
    let cost = |i: usize, x: usize| cols[x - x0] * 6.0 + ((x as f32 - guess[i]) / h).powi(2) * near;
    let mut best: Vec<f32> = places[0].iter().map(|&x| cost(0, x)).collect();
    let mut back: Vec<Vec<usize>> = Vec::new();
    for i in 1..guess.len() {
        let expected = (guess[i] - guess[i - 1]).max(1.0);
        let (mut next, mut from) = (Vec::with_capacity(places[i].len()), Vec::with_capacity(places[i].len()));
        for &x in &places[i] {
            let (mut c, mut j) = (f32::INFINITY, 0);
            for (k, &p) in places[i - 1].iter().enumerate() {
                let ratio = (x as f32 - p as f32) / expected;
                let t = best[k] + if ratio < 0.35 { 50.0 } else { ratio.ln().powi(2) * width };
                if t < c {
                    (c, j) = (t, k);
                }
            }
            next.push(c + cost(i, x));
            from.push(j);
        }
        best = next;
        back.push(from);
    }
    let mut j = (0..best.len()).min_by(|&a, &b| best[a].total_cmp(&best[b]))?;
    let mut out = vec![places[guess.len() - 1][j] as f32];
    for i in (0..back.len()).rev() {
        j = back[i][j];
        out.push(places[i][j] as f32);
    }
    out.reverse();
    Some(out)
}

/// Une ligne annoncée est-elle possible sur une image de cette taille ?
fn plausible(at: &[f32; 5], w: f32, h: f32) -> bool {
    let [x1, y1, x2, y2, size] = *at;
    at.iter().all(|v| v.is_finite())
        && x1 >= -0.02 * w
        && x2 <= 1.02 * w
        && x2 - x1 >= size * 0.3
        && y1.min(y2) > 0.0
        && y1.max(y2) <= 1.02 * h
        && (4.0..h * 0.5).contains(&size)
        && ((y2 - y1) / (x2 - x1)).abs() < 0.5
}

fn place_line(ink: &Ink, line: &ReadLine) -> Option<PlacedLine> {
    let at = line.at.filter(|a| plausible(a, ink.w as f32, ink.h as f32))?;
    let [x1, y1, x2, y2, h] = at;
    let from = (x1 - h).max(0.0) as usize;
    let to = ((x2 + h) as usize).min(ink.w);
    let inside = (x1.max(0.0) as usize)..(x2 as usize).clamp(x1.max(0.0) as usize + 1, ink.w);

    // recale la ligne sur l'écriture la plus proche (une demi-hauteur au plus, pour ne pas changer de ligne)
    let step = (h * 0.08).max(1.0);
    let steps = (h * 0.5 / step) as i32;
    let mut found: Option<(f32, f32, [f32; 5])> = None;
    for a in -steps..=steps {
        for b in -steps..=steps {
            let (da, db) = (a as f32 * step, b as f32 * step);
            let l = [x1, y1 + da, x2, y2 + db, h];
            let cols = ink.columns(&l, inside.clone());
            let mean = cols.iter().sum::<f32>() / cols.len() as f32;
            let score = mean - 0.02 * (da.abs() + db.abs()) / h;
            if found.as_ref().map_or(true, |f| score > f.0) {
                found = Some((score, mean, l));
            }
        }
    }
    let (_, mean, at) = found?;
    if mean < MIN_INK {
        return None;
    }
    Some(PlacedLine { at, words: place_words(ink, line, &at, from..to) })
}

fn place_words(ink: &Ink, line: &ReadLine, at: &[f32; 5], xs: Range<usize>) -> Vec<Span> {
    let tokens: Vec<&str> = line.text.split_whitespace().collect();
    let none = vec![None; tokens.len()];
    if line.words.len() != tokens.len() || tokens.len() > MAX_WORDS {
        return none;
    }
    // les mots que Claude a placés, de gauche à droite
    let known: Vec<(usize, f32, f32)> = line.words.iter().enumerate().filter_map(|(i, s)| s.map(|(a, b)| (i, a, b))).collect();
    if known.is_empty() || known.iter().any(|k| k.2 <= k.1) || known.windows(2).any(|p| p[1].1 <= p[0].1) {
        return none;
    }
    let h = at[4];
    let mut cols = ink.columns(at, xs.clone());
    let r = ((h * 0.06) as usize).max(1);
    cols = (0..cols.len())
        .map(|i| {
            let s = &cols[i.saturating_sub(r)..(i + r + 1).min(cols.len())];
            s.iter().sum::<f32>() / s.len() as f32
        })
        .collect();

    let mut said = vec![known[0].1];
    said.extend(known.windows(2).map(|p| (p[0].2 + p[1].1) / 2.0));
    said.push(known[known.len() - 1].2);
    let Some(a) = cuts(&cols, xs.start, &said, h, h * 1.3, 0.5, 4.0) else { return none };

    // seconde recherche, sans rien savoir des mots annoncés : seulement les deux bouts et la longueur des mots
    let (start, end) = (a[0], a[a.len() - 1]);
    let sizes: Vec<f32> = known.iter().map(|k| letters(tokens[k.0])).collect();
    let total: f32 = sizes.iter().sum();
    let mut by_length = vec![start];
    let mut done = 0.0;
    for s in &sizes {
        done += s;
        by_length.push(start + (end - start) * done / total);
    }
    let Some(b) = cuts(&cols, xs.start, &by_length, h, h * 2.2, 0.12, 6.0) else { return none };

    // deux coupures dans le même blanc se valent : on compte l'encre qui les sépare, pas la distance
    let inked = |x: f32| cols[(x as usize).saturating_sub(xs.start).min(cols.len() - 1)] > INKED;
    let apart = |a: f32, b: f32| (a.min(b) as usize..a.max(b) as usize).filter(|&x| inked(x as f32)).count() as f32;
    let mut out = none;
    for (n, k) in known.iter().enumerate() {
        if apart(a[n], b[n]).max(apart(a[n + 1], b[n + 1])) >= h * 0.4 {
            continue;
        }
        // le repère s'arrête à l'écriture, pas au milieu du blanc
        let (mut left, mut right) = (a[n], a[n + 1]);
        while right - left > h * 0.3 && !inked(left) {
            left += 1.0;
        }
        while right - left > h * 0.3 && !inked(right) {
            right -= 1.0;
        }
        out[k.0] = Some((left, right));
    }
    out
}

/// Vérifie sur l'image les places annoncées. `img` est l'image montrée à Claude, `zone` la partie
/// de l'image entière qu'elle montre. Rend une place (ou rien) par ligne, dans le même ordre.
pub fn place(img: &DynamicImage, zone: Zone, lines: &[ReadLine]) -> Vec<Option<PlacedLine>> {
    let mut sizes: Vec<f32> = lines.iter().filter_map(|l| l.at).map(|a| a[4]).filter(|h| h.is_finite()).collect();
    if sizes.is_empty() {
        return vec![None; lines.len()];
    }
    sizes.sort_by(f32::total_cmp);
    let gray = img.to_luma8();
    let ink = Ink::new(&gray, sizes[sizes.len() / 2].clamp(8.0, 200.0) as usize);
    let (w, h) = (gray.width() as f32, gray.height() as f32);
    let fx = |x: f32| round((zone[0] + x / w * zone[2]).clamp(0.0, 1.0));
    let fy = |y: f32| round((zone[1] + y / h * zone[3]).clamp(0.0, 1.0));
    lines
        .iter()
        .map(|l| {
            let p = place_line(&ink, l)?;
            let [x1, y1, x2, y2, size] = p.at;
            Some(PlacedLine {
                at: [fx(x1), fy(y1), fx(x2), fy(y2), round(size / h * zone[3])],
                words: p.words.iter().map(|s| s.map(|(a, b)| (fx(a), fx(b)))).collect(),
            })
        })
        .collect()
}

/// Un dix-millième de l'image suffit, et la sauvegarde reste légère.
fn round(v: f32) -> f32 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Luma;

    /// Une page claire ; chaque mot est une suite de jambages de 20 px de haut.
    fn page(lines: &[(f32, &[(u32, u32)])]) -> DynamicImage {
        let mut img = GrayImage::from_pixel(900, 400, Luma([215]));
        for (y, words) in lines {
            for &(a, b) in *words {
                for x in (a..b).filter(|x| x % 7 < 5) {
                    for d in 0..20 {
                        img.put_pixel(x, *y as u32 - d, Luma([50]));
                    }
                }
            }
        }
        DynamicImage::ImageLuma8(img)
    }

    fn line(text: &str, at: [f32; 5], words: &[(f32, f32)]) -> ReadLine {
        ReadLine { text: text.into(), at: Some(at), words: words.iter().map(|w| Some(*w)).collect() }
    }

    #[test]
    fn recale_la_ligne_et_les_mots() {
        let img = page(&[(100.0, &[(50, 130), (160, 240), (270, 420)]), (200.0, &[(50, 300)])]);
        // annoncé 12 px trop bas, mots décalés de 10 px
        let l = line("Jean Rose laboureur", [55.0, 112.0, 425.0, 112.0, 36.0], &[(60.0, 142.0), (170.0, 250.0), (280.0, 425.0)]);
        let p = place(&img, WHOLE, &[l]).remove(0).unwrap();
        assert!((p.at[1] * 400.0 - 100.0).abs() < 8.0, "ligne recalée : {:?}", p.at);
        let (a, b) = p.words[1].expect("mot sûr");
        assert!((a * 900.0 - 160.0).abs() < 8.0 && (b * 900.0 - 240.0).abs() < 8.0, "{a} {b}");
    }

    #[test]
    fn pas_de_repere_sans_encre() {
        let img = page(&[(100.0, &[(50, 400)])]);
        let blanc = line("rien ici", [50.0, 300.0, 400.0, 300.0, 36.0], &[(50.0, 200.0), (210.0, 400.0)]);
        let dehors = line("rien", [50.0, 900.0, 400.0, 900.0, 36.0], &[(50.0, 400.0)]);
        let sans = ReadLine { text: "sans place".into(), at: None, words: vec![] };
        assert_eq!(place(&img, WHOLE, &[blanc, dehors, sans]), vec![None, None, None]);
    }

    #[test]
    fn mot_douteux_sans_place() {
        // « a » annoncé sur la moitié de la ligne : la longueur des mots dit le contraire
        let img = page(&[(100.0, &[(50, 90), (110, 400)])]);
        let l = line("a Magdelaine", [50.0, 100.0, 400.0, 100.0, 30.0], &[(50.0, 290.0), (300.0, 400.0)]);
        let p = place(&img, WHOLE, &[l]).remove(0).expect("la ligne, elle, est sûre");
        assert_eq!(p.words, vec![None, None]);
    }

    #[test]
    fn partie_de_l_image() {
        let img = page(&[(100.0, &[(50, 400)])]);
        let l = line("Jean", [50.0, 100.0, 400.0, 100.0, 36.0], &[(50.0, 400.0)]);
        let tout = place(&img, WHOLE, std::slice::from_ref(&l)).remove(0).unwrap();
        let bas = place(&img, [0.0, 0.5, 1.0, 0.5], &[l]).remove(0).unwrap();
        assert!((bas.at[1] - (0.5 + tout.at[1] / 2.0)).abs() < 0.001);
        assert!((bas.at[4] - tout.at[4] / 2.0).abs() < 0.001);
    }
}
