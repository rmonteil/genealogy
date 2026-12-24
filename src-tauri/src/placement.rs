//! Place du texte sur l'image d'un acte.
//!
//! Claude lit bien une écriture, mais ne sait pas dire où elle est sur l'image : ses positions en
//! pixels étaient fausses (essais du 24/12/2026, voir docs/LECTURE-ACTES.md). Les lignes d'écriture
//! sont donc trouvées ici, sur l'encre, et numérotées sur l'image qu'on lui montre ; il dit seulement
//! ce qui est écrit sur chaque numéro.
//!
//! Dans une ligne, les coupures entre mots sont cherchées deux fois, avec deux façons différentes
//! d'estimer la longueur des mots. Un mot n'a de place que si les deux donnent la même.
//!
//! Mieux vaut pas de repère qu'un repère faux : l'interface montre alors la ligne entière, ou rien.

use image::{DynamicImage, GrayImage, Rgb, RgbImage};
use serde::{Deserialize, Serialize};
use std::ops::Range;

/// Bords gauche et droit d'un mot, ou rien si sa place n'est pas sûre.
pub type Span = Option<(f32, f32)>;

/// Une ligne lue, avec les numéros des lignes de l'image où elle se trouve.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct ReadLine {
    pub text: String,
    /// vide si Claude ne sait pas ; plusieurs si l'application a coupé la ligne en morceaux
    pub on: Vec<usize>,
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

/// Encre d'une colonne à partir de laquelle elle porte de l'écriture.
const INKED: f32 = 0.1;
/// Poids d'une largeur de lettre inhabituelle, et de l'encre laissée hors de la ligne.
const SCALE: f32 = 8.0;
const LEFT: f32 = 0.25;
/// Blanc le plus étroit autour d'un mot, et le plus large à l'intérieur (en hauteurs d'écriture).
const GAP: f32 = 0.12;
const HOLE: f32 = 0.3;
/// Deux découpages dont le coût diffère de moins que cela sont aussi vraisemblables l'un que l'autre.
const DOUBT: f32 = 0.4;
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
        let around = |x: usize, y: usize| {
            let (t, b) = (y.saturating_sub(radius), (y + radius + 1).min(h));
            let (l, r) = (x.saturating_sub(radius), (x + radius + 1).min(w));
            let area = ((b - t) * (r - l)) as f64;
            let get = |s: &[f64]| (s[b * (w + 1) + r] - s[t * (w + 1) + r] - s[b * (w + 1) + l] + s[t * (w + 1) + l]) / area;
            let mean = get(&sum);
            (mean, get(&sq) - mean * mean)
        };
        // le grain du papier et l'encre qui transparaît du verso ont peu d'écart à côté de l'écriture
        let sample: Vec<f32> = (0..h).step_by(7).flat_map(|y| (0..w).step_by(7).map(move |x| (x, y))).map(|(x, y)| around(x, y).1 as f32).collect();
        let least = (percentile(&sample, 0.8) as f64 * 0.49).max(36.0);
        let mut v = vec![0f32; w * h];
        for y in 0..h {
            for x in 0..w {
                let (mean, var) = around(x, y);
                v[y * w + x] = (((mean - px[y * w + x] as f64) / var.max(least).sqrt() - 0.6).clamp(0.0, 2.0) / 2.0) as f32;
            }
        }
        Ink { w, h, v }
    }

    /// Encre moyenne de chaque colonne de `xs`, dans la bande des petites lettres au-dessus de la ligne.
    fn columns(&self, line: &[f32; 5], xs: Range<usize>) -> Vec<f32> {
        let h = line[4];
        let (up, down) = ((h * 0.55) as i32, (h * 0.1) as i32);
        let cols: Vec<f32> = xs
            .map(|x| {
                let base = height_at(line, x as f32);
                let total: f32 = (-up..=down)
                    .map(|d| {
                        let y = (base + d as f32).round();
                        if y < 0.0 || y >= self.h as f32 { 0.0 } else { self.v[y as usize * self.w + x] }
                    })
                    .sum();
                total / (up + down + 1) as f32
            })
            .collect();
        smooth(&cols, ((h * 0.06) as usize).max(1))
    }

    /// Encre de bandes verticales de largeur `sw`, ligne de points par ligne de points.
    fn strips(&self, xs: &[usize], sw: usize) -> Vec<Vec<f32>> {
        let mut out = vec![vec![0f32; self.h]; xs.len()];
        for (y, row) in self.v.chunks(self.w.max(1)).enumerate() {
            for (c, &x) in xs.iter().enumerate() {
                out[c][y] = row[x..x + sw].iter().sum::<f32>() / sw as f32;
            }
        }
        out
    }
}

/// Hauteur de la ligne d'écriture à l'abscisse `x`.
fn height_at(l: &[f32; 5], x: f32) -> f32 {
    l[1] + (l[3] - l[1]) * (x - l[0]) / (l[2] - l[0]).max(1.0)
}

fn percentile(v: &[f32], p: f32) -> f32 {
    let mut s = v.to_vec();
    s.sort_by(f32::total_cmp);
    s.get((p * s.len().saturating_sub(1) as f32) as usize).copied().unwrap_or(0.0)
}

/// Moyenne glissante sur `r` valeurs de chaque côté.
fn smooth(v: &[f32], r: usize) -> Vec<f32> {
    (0..v.len())
        .map(|i| {
            let s = &v[i.saturating_sub(r)..(i + r + 1).min(v.len())];
            s.iter().sum::<f32>() / s.len() as f32
        })
        .collect()
}

/// Droite la plus proche de points (moindres carrés) : pente, hauteur en 0.
fn fit(points: &[(f32, f32)]) -> (f32, f32) {
    let n = points.len() as f32;
    let (mx, my) = (points.iter().map(|p| p.0).sum::<f32>() / n, points.iter().map(|p| p.1).sum::<f32>() / n);
    let var: f32 = points.iter().map(|p| (p.0 - mx).powi(2)).sum();
    let slope = if var == 0.0 { 0.0 } else { points.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum::<f32>() / var };
    (slope, my - slope * mx)
}

/// Écart entre deux lignes d'écriture, en pixels : l'écart où les bandes d'encre se superposent le mieux.
fn pitch(ink: &Ink) -> f32 {
    let sw = 60.min(ink.w);
    let xs: Vec<usize> = (0..=ink.w - sw).step_by(sw).collect();
    let most = 140.min(ink.h / 2);
    if most < 20 {
        return 40.0;
    }
    let mut score = vec![0f32; most];
    for p in ink.strips(&xs, sw) {
        let slow = smooth(&smooth(&p, 40), 40);
        let d: Vec<f32> = p.iter().zip(slow).map(|(a, b)| a - b).collect();
        for (lag, s) in score.iter_mut().enumerate().skip(10) {
            *s += d.iter().zip(&d[lag..]).map(|(a, b)| a * b).sum::<f32>() / (ink.h - lag) as f32;
        }
    }
    let peaks: Vec<usize> = (12..most.saturating_sub(2)).filter(|&i| score[i] > 0.0 && score[i - 2..=i + 2].iter().all(|v| *v <= score[i])).collect();
    let best = peaks.iter().map(|&i| score[i]).fold(0.0, f32::max);
    peaks.iter().find(|&&i| score[i] > 0.7 * best).map_or(40.0, |&i| i as f32)
}

/// Suit les lignes d'écriture de bande en bande entre `x0` et `x1`.
/// Une ligne trouvée : ses deux bouts et la hauteur de l'écriture.
fn follow(ink: &Ink, p: f32, x0: usize, x1: usize) -> Vec<[f32; 5]> {
    let sw = ((p * 1.2) as usize).max(16);
    let st = sw / 2;
    if x1 < x0 + sw + st {
        return Vec::new();
    }
    let xs: Vec<usize> = (x0..=x1 - sw).step_by(st).collect();
    let r = ((p * 0.12) as usize).max(1);
    let near = ((p * 0.3) as usize).max(1);
    // sommets d'encre de chaque bande
    let peaks: Vec<Vec<f32>> = ink
        .strips(&xs, sw)
        .iter()
        .map(|v| {
            let v = smooth(&smooth(v, r), r);
            (0..v.len())
                .filter(|&y| v[y] > 0.085 && v[y.saturating_sub(near)..(y + near + 1).min(v.len())].iter().all(|o| *o <= v[y]))
                .map(|y| y as f32)
                .collect()
        })
        .collect();

    let mut tracks: Vec<Vec<(f32, f32)>> = Vec::new();
    for (c, found) in peaks.iter().enumerate() {
        let c = c as f32;
        let mut links = Vec::new();
        for (i, t) in tracks.iter().enumerate() {
            let last = t[t.len() - 1];
            if c - last.0 > 5.0 {
                continue;
            }
            let recent = &t[t.len().saturating_sub(10)..];
            let limit = st as f32 * 0.12;
            let slope = if recent.len() >= 4 { fit(recent).0 } else { fit(recent).0.clamp(-limit, limit) };
            let end = &t[t.len().saturating_sub(3)..];
            let n = end.len() as f32;
            let (mx, my) = (end.iter().map(|q| q.0).sum::<f32>() / n, end.iter().map(|q| q.1).sum::<f32>() / n);
            for (k, y) in found.iter().enumerate() {
                let d = (y - my - slope * (c - mx)).abs();
                if d < p * 0.3 {
                    links.push((d + 3.0 * (c - last.0) - recent.len().min(8) as f32 * 0.5, i, k));
                }
            }
        }
        links.sort_by(|a, b| a.0.total_cmp(&b.0));
        let (mut grown, mut used) = (vec![false; tracks.len()], vec![false; found.len()]);
        for (_, i, k) in links {
            if !grown[i] && !used[k] {
                (grown[i], used[k]) = (true, true);
                tracks[i].push((c, found[k]));
            }
        }
        tracks.extend(found.iter().zip(&used).filter(|(_, u)| !**u).map(|(y, _)| vec![(c, *y)]));
    }
    let x = |c: f32| x0 as f32 + c * st as f32 + sw as f32 / 2.0;
    tracks
        .iter()
        .filter(|t| t.len() >= 3)
        .map(|t| {
            let (slope, at0) = fit(t);
            let (a, b) = (t[0].0, t[t.len() - 1].0);
            // les sommets sont au milieu des petites lettres ; la ligne d'écriture est un quart plus bas
            [x(a), at0 + slope * a + p * 0.25, x(b), at0 + slope * b + p * 0.25, p]
        })
        .filter(|l| ((l[3] - l[1]) / (l[2] - l[0])).abs() < 0.35)
        .collect()
}

/// Colonnes de la page (deux pages d'un registre, marge) : là où presque aucune ligne ne passe.
fn page_columns(ink: &Ink, p: f32, lines: &[[f32; 5]]) -> Vec<usize> {
    let long: Vec<&[f32; 5]> = lines.iter().filter(|l| l[2] - l[0] > 6.0 * p).collect();
    let mut cuts = vec![0];
    if long.len() >= 12 {
        let mut n = vec![0f32; ink.w];
        for l in &long {
            let xs = around(ink, l, p);
            let cols = ink.columns(l, xs.clone());
            let least = 0.25 * percentile(&cols, 0.85);
            for (x, _) in xs.zip(cols).filter(|(_, v)| *v > least) {
                n[x] += 1.0;
            }
        }
        let n = smooth(&n, (p * 0.2) as usize);
        let (r, near) = ((10.0 * p) as usize, (2.0 * p) as usize);
        for x in r / 2..ink.w.saturating_sub(r / 2) {
            let side = percentile(&n[x.saturating_sub(r)..x], 0.75).min(percentile(&n[x + 1..(x + r).min(ink.w)], 0.75));
            let lowest = n[x.saturating_sub(near)..(x + near).min(ink.w)].iter().all(|v| *v >= n[x]);
            if lowest && n[x] < 0.35 * side && side > 0.2 * long.len() as f32 && x - cuts[cuts.len() - 1] > (3.0 * p) as usize {
                cuts.push(x);
            }
        }
    }
    cuts.push(ink.w);
    cuts
}

fn around(ink: &Ink, l: &[f32; 5], margin: f32) -> Range<usize> {
    (l[0] - margin).max(0.0) as usize..((l[2] + margin) as usize).min(ink.w)
}

/// Lignes d'écriture entre `x0` et `x1`, arrêtées là où l'écriture s'arrête, de haut en bas.
fn column_lines(ink: &Ink, p: f32, x0: usize, x1: usize) -> Vec<[f32; 5]> {
    let rough: Vec<([f32; 5], usize, Vec<f32>)> = follow(ink, p, x0, x1)
        .into_iter()
        .map(|l| {
            let xs = around(ink, &l, p * 1.5);
            let xs = xs.start.max(x0)..xs.end.min(x1);
            let cols = ink.columns(&l, xs.clone());
            (l, xs.start, cols)
        })
        .collect();
    let usual = percentile(&rough.iter().map(|r| percentile(&r.2, 0.75)).collect::<Vec<_>>(), 0.5);
    let least = (0.3 * usual).max(0.09);
    let mut parts: Vec<[f32; 5]> = Vec::new();
    for (l, start, cols) in &rough {
        let inked: Vec<usize> = (0..cols.len()).filter(|&i| cols[i] > least).collect();
        // un blanc de deux hauteurs sépare deux textes (une signature à droite de l'acte, par exemple)
        for run in inked.chunk_by(|a, b| b - a <= (p * 2.0) as usize) {
            // une tache ou le grain du papier, plus pâles que l'écriture, ne commencent ni ne finissent une ligne
            let mut bits: &[&[usize]] = &run.chunk_by(|a, b| b - a <= (p * 0.5) as usize).collect::<Vec<_>>();
            let pale = |bit: &[usize]| bit.iter().map(|&i| cols[i]).sum::<f32>() < 0.6 * usual * bit.len() as f32;
            while let [first, rest @ ..] = bits {
                if rest.is_empty() || !pale(first) {
                    break;
                }
                bits = rest;
            }
            while let [rest @ .., last] = bits {
                if rest.is_empty() || !pale(last) {
                    break;
                }
                bits = rest;
            }
            let run = bits.concat();
            let (a, b) = (run[0], run[run.len() - 1]);
            let mean = cols[a..=b].iter().sum::<f32>() / (b - a + 1) as f32;
            if ((b - a) as f32) < p * 0.8 || mean < 0.5 * usual || (run.len() as f32) < 0.45 * (b - a + 1) as f32 {
                continue;
            }
            let (a, b) = ((start + a) as f32, (start + b) as f32);
            parts.push([a, height_at(l, a), b, height_at(l, b), p]);
        }
    }
    // une longue suite de travers, à côté de lignes qui vont toutes dans un autre sens, saute d'une ligne à l'autre
    let slope = |l: &[f32; 5]| (l[3] - l[1]) / (l[2] - l[0]);
    let long: Vec<[f32; 5]> = parts.iter().filter(|l| l[2] - l[0] > 6.0 * p).copied().collect();
    parts.retain(|s| {
        let mut close: Vec<(f32, f32)> = long
            .iter()
            .filter(|k| *k != s && s[2].min(k[2]) - s[0].max(k[0]) > 0.5 * (s[2] - s[0]))
            .map(|k| ((height_at(k, (s[0] + s[2]) / 2.0) - (s[1] + s[3]) / 2.0).abs(), slope(k)))
            .filter(|k| k.0 < 3.0 * p)
            .collect();
        close.sort_by(|a, b| a.0.total_cmp(&b.0));
        close.truncate(5);
        let lean = percentile(&close.iter().map(|k| k.1).collect::<Vec<_>>(), 0.5);
        s[2] - s[0] <= 6.0 * p || close.len() < 3 || (slope(s) - lean).abs() < 0.07
    });
    // deux suites sur la même écriture : garder la plus longue
    parts.sort_by(|a, b| (b[2] - b[0]).total_cmp(&(a[2] - a[0])));
    let mut kept: Vec<[f32; 5]> = Vec::new();
    for s in parts {
        let double = kept.iter().any(|k| {
            let (a, b) = (s[0].max(k[0]), s[2].min(k[2]));
            let m = (a + b) / 2.0;
            b - a > 0.4 * (s[2] - s[0]) && (height_at(&s, m) - height_at(k, m)).abs() < p * 0.45
        });
        if !double {
            kept.push(s);
        }
    }
    // deux morceaux bout à bout : une seule ligne
    while let Some((i, j)) = (0..kept.len()).flat_map(|i| (0..kept.len()).map(move |j| (i, j))).find(|&(i, j)| {
        let (a, b) = (&kept[i], &kept[j]);
        let (gap, m) = (b[0] - a[2], (a[2] + b[0]) / 2.0);
        i != j
            && gap > -0.5 * p
            && gap < 2.0 * p
            && (height_at(a, m) - height_at(b, m)).abs() < p * 0.3
            && ((b[3] - a[1]) / (b[2] - a[0])).abs() < 0.2
    }) {
        let b = kept[j];
        kept[i][2] = b[2];
        kept[i][3] = b[3];
        kept.remove(j);
    }
    kept.sort_by(|a, b| (a[1] + a[3]).total_cmp(&(b[1] + b[3])));
    kept
}

/// Chiffres de 5 points sur 7, une rangée par nombre : pas besoin d'une police pour numéroter.
const DIGITS: [[u8; 7]; 10] = [
    [14, 17, 19, 21, 25, 17, 14],
    [4, 12, 4, 4, 4, 4, 14],
    [14, 17, 1, 2, 4, 8, 31],
    [31, 2, 4, 2, 1, 17, 14],
    [2, 6, 10, 18, 31, 2, 2],
    [31, 16, 30, 1, 1, 17, 14],
    [6, 8, 16, 30, 17, 17, 14],
    [31, 1, 2, 4, 8, 8, 8],
    [14, 17, 17, 14, 17, 17, 14],
    [14, 17, 17, 15, 1, 2, 12],
];

/// L'image d'un acte et ses lignes d'écriture, numérotées à partir de 1.
pub struct Page {
    ink: Ink,
    pub lines: Vec<[f32; 5]>,
}

impl Page {
    pub fn find(img: &DynamicImage) -> Page {
        let gray = img.to_luma8();
        let p = pitch(&Ink::new(&gray, 22));
        let ink = Ink::new(&gray, ((p * 0.7) as usize).max(10));
        let cuts = page_columns(&ink, p, &follow(&ink, p, 0, ink.w));
        let lines = cuts.windows(2).flat_map(|c| column_lines(&ink, p, c[0], c[1])).collect();
        Page { ink, lines }
    }

    /// L'image avec le numéro de chaque ligne juste avant son début.
    pub fn numbered(&self, img: &DynamicImage) -> RgbImage {
        let mut out = img.to_rgb8();
        for (i, l) in self.lines.iter().enumerate() {
            let text = (i + 1).to_string();
            let dot = if l[4] >= 40.0 { 3 } else { 2 };
            let (w, h) = ((text.len() * 6 + 1) as i32 * dot, 9 * dot);
            // là où l'étiquette cache le moins d'encre, tout près du début de la ligne
            let base = l[1] - l[4] * 0.25 - h as f32 / 2.0;
            let reach = (l[4] * 0.9) as i32;
            let mut best = (f32::INFINITY, 0, 0);
            for back in (2..=reach).step_by(3) {
                for up in [0.0, -0.2, 0.2] {
                    let x = (l[0] as i32 - w - back).clamp(0, (self.ink.w as i32 - w).max(0));
                    let y = ((base + up * l[4]) as i32).clamp(0, (self.ink.h as i32 - h).max(0));
                    let hidden: f32 = (y..(y + h).min(self.ink.h as i32))
                        .flat_map(|v| (x..(x + w).min(self.ink.w as i32)).map(move |u| (u, v)))
                        .map(|(u, v)| self.ink.v[v as usize * self.ink.w + u as usize])
                        .sum();
                    let cost = hidden / (w * h) as f32 + 0.05 * back as f32 / l[4] + 0.1 * up.abs();
                    if cost < best.0 {
                        best = (cost, x, y);
                    }
                }
            }
            let (_, x, y) = best;
            let mut dots = |u: i32, v: i32, color: Rgb<u8>| {
                if u >= 0 && v >= 0 && (u as u32) < out.width() && (v as u32) < out.height() {
                    out.put_pixel(u as u32, v as u32, color);
                }
            };
            for v in 0..h {
                for u in 0..w {
                    let (cell, col, row) = (u / dot / 6, u / dot % 6, v / dot);
                    let digit = text.as_bytes().get(cell as usize).map(|d| DIGITS[(d - b'0') as usize]);
                    let on = matches!((digit, col, row), (Some(d), 1..=5, 1..=7) if d[row as usize - 1] >> (5 - col) & 1 == 1);
                    dots(x + u, y + v, if on { Rgb([200, 0, 0]) } else { Rgb([255, 240, 0]) });
                }
            }
        }
        out
    }

    /// Place de chaque ligne lue. `zone` : la partie de l'image entière que montre cette page.
    /// Rend une place (ou rien) par ligne, dans le même ordre.
    pub fn place(&self, zone: Zone, lines: &[ReadLine]) -> Vec<Option<PlacedLine>> {
        let (w, h) = (self.ink.w as f32, self.ink.h as f32);
        let fx = |x: f32| round((zone[0] + x / w * zone[2]).clamp(0.0, 1.0));
        let fy = |y: f32| round((zone[1] + y / h * zone[3]).clamp(0.0, 1.0));
        let found: Vec<Option<[f32; 5]>> = lines.iter().map(|l| self.line(lines, l)).collect();
        // longueur d'une lettre dans cette écriture : une ligne bien trop longue ou trop courte est mal numérotée
        let size = |l: &ReadLine, at: &[f32; 5]| (at[2] - at[0]) / l.text.split_whitespace().map(letters).sum::<f32>().max(1.0);
        let sizes: Vec<f32> = lines.iter().zip(&found).filter_map(|(l, a)| a.map(|a| size(l, &a))).collect();
        let usual = percentile(&sizes, 0.5);
        lines
            .iter()
            .zip(found)
            .map(|(l, at)| {
                let at = at.filter(|a| (0.5..2.0).contains(&(size(l, a) / usual)))?;
                let [x1, y1, x2, y2, size] = at;
                Some(PlacedLine {
                    at: [fx(x1), fy(y1), fx(x2), fy(y2), round(size / h * zone[3])],
                    words: place_words(&self.ink, &l.text, &at, usual).iter().map(|s| s.map(|(a, b)| (fx(a), fx(b)))).collect(),
                })
            })
            .collect()
    }

    /// La ligne de l'image où se trouve `l` : rien si un numéro n'existe pas ou sert deux fois.
    fn line(&self, all: &[ReadLine], l: &ReadLine) -> Option<[f32; 5]> {
        let mut parts = Vec::new();
        for n in &l.on {
            if all.iter().flat_map(|o| &o.on).filter(|o| *o == n).count() != 1 {
                return None;
            }
            parts.push(*self.lines.get(n.checked_sub(1)?)?);
        }
        // un morceau pris dans l'étendue d'un autre n'ajoute rien
        parts.sort_by(|a, b| (b[2] - b[0]).total_cmp(&(a[2] - a[0])));
        let mut wide: Vec<[f32; 5]> = Vec::new();
        for s in parts {
            if !wide.iter().any(|k| s[0] >= k[0] - k[4] && s[2] <= k[2] + k[4]) {
                wide.push(s);
            }
        }
        let mut parts = wide;
        parts.sort_by(|a, b| a[0].total_cmp(&b[0]));
        let (first, last) = (*parts.first()?, *parts.last()?);
        // des morceaux qui ne sont pas à la même hauteur ne font pas une ligne
        let level = parts.windows(2).all(|p| {
            let m = (p[0][2] + p[1][0]) / 2.0;
            (height_at(&p[0], m) - height_at(&p[1], m)).abs() < first[4] * 0.6
        });
        let end = parts.iter().map(|p| p[2]).fold(0.0, f32::max);
        level.then_some([first[0], first[1], end, height_at(&last, end), first[4]])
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
/// Rend aussi ce que coûte le meilleur découpage. `reach` : écart permis ; `near` et `width` : poids de la distance et de la largeur des mots.
fn cuts(cols: &[f32], x0: usize, guess: &[f32], h: f32, reach: f32, near: f32, width: f32) -> Option<(f32, Vec<f32>)> {
    let last = x0 + cols.len();
    let step = ((h / 15.0).round() as usize).max(1);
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
    let cost = best[j];
    let mut out = vec![places[guess.len() - 1][j] as f32];
    for i in (0..back.len()).rev() {
        j = back[i][j];
        out.push(places[i][j] as f32);
    }
    out.reverse();
    Some((cost, out))
}

/// Place des mots d'une ligne. `usual` : largeur habituelle d'une lettre dans cet acte.
fn place_words(ink: &Ink, text: &str, at: &[f32; 5], usual: f32) -> Vec<Span> {
    let tokens: Vec<&str> = text.split_whitespace().collect();
    let mut out = vec![None; tokens.len()];
    // « [?] » qualifie le mot d'avant, il n'est pas écrit sur l'acte
    let real: Vec<usize> = (0..tokens.len()).filter(|&i| tokens[i].chars().any(char::is_alphanumeric)).collect();
    // un passage illisible peut avoir n'importe quelle longueur
    if real.is_empty() || real.len() > MAX_WORDS || text.contains("[illisible") {
        return out;
    }
    let h = at[4];
    let xs = around(ink, at, h * 0.3);
    let cols = ink.columns(at, xs.clone());
    let search = |size: fn(&str) -> f32, (start, end): (f32, f32), reach: f32, near: f32, width: f32| {
        let total: f32 = real.iter().map(|&i| size(tokens[i])).sum();
        let mut guess = vec![start];
        let mut done = 0.0;
        for &i in &real {
            done += size(tokens[i]);
            guess.push(start + (end - start) * done / total);
        }
        cuts(&cols, xs.start, &guess, h, h * reach, near, width)
    };
    // la ligne trouvée peut déborder sur une tache ou sur le texte d'à côté : essayer aussi de l'arrêter à un blanc
    let total: f32 = real.iter().map(|&i| letters(tokens[i])).sum();
    let inked: Vec<usize> = (0..cols.len()).filter(|&i| cols[i] > INKED).collect();
    let runs: Vec<(f32, f32, f32)> = inked
        .chunk_by(|a, b| ((b - a) as f32) < h * 0.7)
        .map(|r| ((xs.start + r[0]) as f32, (xs.start + r[r.len() - 1]) as f32, r.len() as f32 / h))
        .collect();
    let ink_total: f32 = runs.iter().map(|r| r.2).sum();
    let mut tries: Vec<(f32, Vec<f32>)> = Vec::new();
    for (i, first) in runs.iter().enumerate().take(4) {
        for (j, last) in runs.iter().enumerate().skip(runs.len().saturating_sub(4).max(i)) {
            let ends = (first.0, last.1);
            if ends.1 - ends.0 < h * 0.3 {
                continue;
            }
            let left_out = ink_total - runs[i..=j].iter().map(|r| r.2).sum::<f32>();
            let scale = ((ends.1 - ends.0) / total / usual).ln().powi(2);
            let more = scale * SCALE + left_out * LEFT;
            for (size, reach, near, width) in [(letters as fn(&str) -> f32, 2.2, 0.12, 6.0), (plain, 3.0, 0.03, 3.0), (letters, 4.0, 0.0, 2.0)] {
                if let Some((cost, a)) = search(size, ends, reach, near, width) {
                    tries.push((cost / real.len() as f32 + more, a));
                }
            }
        }
    }
    let best = tries.iter().map(|t| t.0).fold(f32::INFINITY, f32::min);
    let Some(a) = tries.iter().find(|t| t.0 == best).map(|t| t.1.clone()) else { return out };
    let likely: Vec<&Vec<f32>> = tries.iter().filter(|t| t.0 <= best + DOUBT).map(|t| &t.1).collect();

    // deux coupures dans le même blanc se valent : on compte l'encre qui les sépare, pas la distance
    let inked = |x: f32| cols[(x as usize).saturating_sub(xs.start).min(cols.len() - 1)] > INKED;
    let apart = |a: f32, b: f32| (a.min(b) as usize..a.max(b) as usize).filter(|&x| inked(x as f32)).count() as f32;
    // un vrai blanc autour du mot, et aucun dedans
    let blank = |x: f32| {
        let run = |dir: f32| (0..h as i32).take_while(|d| !inked(x + dir * *d as f32)).count() as f32;
        run(1.0) + run(-1.0) >= h * GAP
    };
    let hole = |a: f32, b: f32| {
        let inside: Vec<usize> = (a as usize..b as usize).filter(|&x| inked(x as f32)).collect();
        inside.windows(2).any(|w| (w[1] - w[0]) as f32 > h * HOLE)
    };
    for (n, &i) in real.iter().enumerate() {
        let agreed = likely.iter().all(|b| apart(a[n], b[n]).max(apart(a[n + 1], b[n + 1])) < h * 0.3);
        if !agreed || !blank(a[n]) || !blank(a[n + 1]) || hole(a[n], a[n + 1]) {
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
        out[i] = Some((left, right));
    }
    out
}

/// Longueur d'un mot si toutes les lettres se valent.
fn plain(word: &str) -> f32 {
    word.chars().filter(|c| c.is_alphanumeric()).count() as f32 + 1.0
}

/// Un dix-millième de l'image suffit, et la sauvegarde reste légère.
fn round(v: f32) -> f32 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Luma;

    /// Une page claire ; chaque mot est une suite de jambages de 14 px de haut.
    fn page(lines: &[(f32, &[(u32, u32)])]) -> DynamicImage {
        let mut img = GrayImage::from_pixel(900, 400, Luma([215]));
        for (y, words) in lines {
            for &(a, b) in *words {
                for x in (a..b).filter(|x| x % 7 < 4) {
                    for d in 0..14 {
                        img.put_pixel(x, *y as u32 - d, Luma([50]));
                    }
                }
            }
        }
        DynamicImage::ImageLuma8(img)
    }

    fn six() -> DynamicImage {
        let full: &[(u32, u32)] = &[(100, 180), (210, 290), (320, 540)];
        page(&[(80.0, full), (120.0, full), (160.0, full), (200.0, full), (240.0, full), (280.0, &[(100, 300)])])
    }

    fn line(text: &str, on: &[usize]) -> ReadLine {
        ReadLine { text: text.into(), on: on.to_vec() }
    }

    #[test]
    fn trouve_et_numerote_les_lignes() {
        let img = six();
        let p = Page::find(&img);
        assert_eq!(p.lines.len(), 6, "{:?}", p.lines);
        for (i, l) in p.lines.iter().enumerate() {
            assert!((l[1] - (80.0 + 40.0 * i as f32)).abs() < 10.0 && (l[0] - 100.0).abs() < 8.0, "{l:?}");
        }
        assert!((p.lines[5][2] - 300.0).abs() < 8.0, "la dernière ligne s'arrête avec l'écriture");
        let seen = p.numbered(&img);
        assert!(seen.pixels().any(|c| *c == Rgb([255, 240, 0])), "des étiquettes jaunes");
        assert!((100..540).all(|x| seen.get_pixel(x, 75) == img.to_rgb8().get_pixel(x, 75)), "l'écriture n'est pas cachée");
        assert!(Page::find(&page(&[])).lines.is_empty());
    }

    #[test]
    fn place_les_mots() {
        let p = Page::find(&six());
        let placed = p.place(WHOLE, &[line("Jean Rose [?] laboureur", &[2]), line("Jean Rose laboureur", &[3])]);
        let words = &placed[1].as_ref().unwrap().words;
        let (a, b) = words[1].expect("mot sûr");
        assert!((a * 900.0 - 210.0).abs() < 8.0 && (b * 900.0 - 290.0).abs() < 8.0, "{a} {b}");
        assert_eq!(placed[0].as_ref().unwrap().words[2], None, "« [?] » n'est pas un mot de l'acte");
    }

    #[test]
    fn numero_douteux_sans_place() {
        let p = Page::find(&six());
        let l = [line("Jean Rose laboureur", &[1]), line("deux fois", &[2]), line("deux fois", &[2]), line("rien", &[40]), line("zéro", &[0]), line("sans", &[])];
        let placed = p.place(WHOLE, &l);
        assert!(placed[0].is_some());
        assert!(placed[1..].iter().all(Option::is_none));
    }

    #[test]
    fn texte_bien_trop_court_pour_la_ligne() {
        let p = Page::find(&six());
        let l = [line("Jean Rose laboureur", &[1]), line("Jean Rose laboureur", &[2]), line("a", &[3])];
        assert_eq!(p.place(WHOLE, &l)[2], None);
    }

    #[test]
    fn partie_de_l_image() {
        let p = Page::find(&six());
        let l = [line("Jean Rose laboureur", &[1])];
        let tout = p.place(WHOLE, &l).remove(0).unwrap();
        let bas = p.place([0.0, 0.5, 1.0, 0.5], &l).remove(0).unwrap();
        assert!((bas.at[1] - (0.5 + tout.at[1] / 2.0)).abs() < 0.001);
        assert!((bas.at[4] - tout.at[4] / 2.0).abs() < 0.001);
    }
}
