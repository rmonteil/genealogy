//! Conversion entre les dates libres saisies en français et les dates GEDCOM.

const MONTHS: [&str; 12] = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MOIS: [&str; 12] = [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
];

fn strip_accents(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'û' | 'ù' | 'ü' => 'u',
            'ô' => 'o',
            'î' | 'ï' => 'i',
            'à' | 'â' => 'a',
            'ç' => 'c',
            c => c,
        })
        .collect()
}

fn month_from_fr(word: &str) -> Option<usize> {
    let w = strip_accents(&word.to_lowercase()).trim_end_matches('.').to_string();
    if w.len() < 3 {
        return None;
    }
    MOIS.iter().position(|m| {
        let m = strip_accents(m);
        m == w || (w.len() >= 3 && m.starts_with(&w))
    })
}

/// « 12/03/1921 », « 3 mars 1921 », « 1921 », « mars 1921 » → date GEDCOM.
fn exact_to_gedcom(s: &str) -> Option<String> {
    let s = s.trim();
    let parts: Vec<&str> = s.split(['/', '-', '.']).map(str::trim).collect();
    let num = |x: &str| x.parse::<u32>().ok();
    match parts.as_slice() {
        [y] if y.len() == 4 && num(y).is_some() => return Some(y.to_string()),
        [d, m, y] if y.len() == 4 => {
            let (d, m) = (num(d)?, num(m)?);
            if (1..=31).contains(&d) && (1..=12).contains(&m) {
                return Some(format!("{d} {} {y}", MONTHS[m as usize - 1]));
            }
        }
        [y, m, d] if y.len() == 4 => {
            let (d, m) = (num(d)?, num(m)?);
            if (1..=31).contains(&d) && (1..=12).contains(&m) {
                return Some(format!("{d} {} {y}", MONTHS[m as usize - 1]));
            }
        }
        [m, y] if y.len() == 4 => {
            let m = num(m)?;
            if (1..=12).contains(&m) {
                return Some(format!("{} {y}", MONTHS[m as usize - 1]));
            }
        }
        _ => {}
    }
    let words: Vec<&str> = s.split_whitespace().collect();
    match words.as_slice() {
        [d, m, y] if y.len() == 4 && num(y).is_some() => {
            let d = num(d.trim_end_matches("er"))?;
            let m = month_from_fr(m)?;
            Some(format!("{d} {} {y}", MONTHS[m]))
        }
        [m, y] if y.len() == 4 && num(y).is_some() => Some(format!("{} {y}", MONTHS[month_from_fr(m)?])),
        _ => None,
    }
}

/// Date libre en français → valeur GEDCOM (une « phrase » entre parenthèses si on ne sait pas la lire).
pub fn to_gedcom(s: &str) -> String {
    let s = s.trim();
    if s.is_empty() {
        return String::new();
    }
    if let Some(d) = exact_to_gedcom(s) {
        return d;
    }
    let lower = s.to_lowercase();
    for (prefix, tag) in [
        ("vers ", "ABT"),
        ("environ ", "ABT"),
        ("env. ", "ABT"),
        ("avant ", "BEF"),
        ("après ", "AFT"),
        ("apres ", "AFT"),
    ] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            if let Some(d) = exact_to_gedcom(&s[s.len() - rest.len()..]) {
                return format!("{tag} {d}");
            }
        }
    }
    if let Some(rest) = lower.strip_prefix("entre ") {
        if let Some((a, b)) = rest.split_once(" et ") {
            if let (Some(a), Some(b)) = (exact_to_gedcom(a), exact_to_gedcom(b)) {
                return format!("BET {a} AND {b}");
            }
        }
    }
    // périodes (lieux de vie)
    if let Some((a, b)) = lower.strip_prefix("de ").and_then(|r| r.split_once(" à ")) {
        if let (Some(a), Some(b)) = (exact_to_gedcom(a), exact_to_gedcom(b)) {
            return format!("FROM {a} TO {b}");
        }
    }
    if let Some((a, b)) = lower.split_once('-') {
        if let (Some(a), Some(b)) = (exact_to_gedcom(a), exact_to_gedcom(b)) {
            return format!("FROM {a} TO {b}");
        }
    }
    if let Some(a) = lower.strip_prefix("depuis ").and_then(exact_to_gedcom) {
        return format!("FROM {a}");
    }
    if let Some(b) = lower.strip_prefix("jusqu’en ").or(lower.strip_prefix("jusqu'en ")).and_then(exact_to_gedcom) {
        return format!("TO {b}");
    }
    format!("({})", s.replace(['(', ')'], ""))
}

fn exact_from_gedcom(s: &str) -> Option<String> {
    let words: Vec<&str> = s.split_whitespace().collect();
    let month = |m: &str| MONTHS.iter().position(|x| x.eq_ignore_ascii_case(m));
    match words.as_slice() {
        [y] if y.parse::<i32>().is_ok() => Some(y.to_string()),
        [m, y] => Some(format!("{} {y}", MOIS[month(m)?])),
        [d, m, y] => {
            let d: u32 = d.parse().ok()?;
            Some(format!("{d:02}/{:02}/{y}", month(m)? + 1))
        }
        _ => None,
    }
}

/// Valeur GEDCOM → date libre en français, lisible par tous.
pub fn from_gedcom(s: &str) -> String {
    let s = s.trim();
    if s.is_empty() {
        return String::new();
    }
    if s.starts_with('(') && s.ends_with(')') {
        return s[1..s.len() - 1].trim().to_string();
    }
    if let Some(d) = exact_from_gedcom(s) {
        return d;
    }
    let (head, rest) = s.split_once(' ').unwrap_or((s, ""));
    let word = match head.to_ascii_uppercase().as_str() {
        "ABT" | "EST" | "CAL" => Some("vers"),
        "BEF" => Some("avant"),
        "AFT" => Some("après"),
        _ => None,
    };
    if let Some(w) = word {
        if let Some(d) = exact_from_gedcom(rest) {
            return format!("{w} {d}");
        }
    }
    if head.eq_ignore_ascii_case("BET") {
        if let Some((a, b)) = rest.split_once(" AND ") {
            if let (Some(a), Some(b)) = (exact_from_gedcom(a), exact_from_gedcom(b)) {
                return format!("entre {a} et {b}");
            }
        }
    }
    if head.eq_ignore_ascii_case("FROM") {
        match rest.split_once(" TO ") {
            Some((a, b)) => {
                if let (Some(a), Some(b)) = (exact_from_gedcom(a), exact_from_gedcom(b)) {
                    return format!("de {a} à {b}");
                }
            }
            None => {
                if let Some(a) = exact_from_gedcom(rest) {
                    return format!("depuis {a}");
                }
            }
        }
    }
    if head.eq_ignore_ascii_case("TO") {
        if let Some(b) = exact_from_gedcom(rest) {
            return format!("jusqu’en {b}");
        }
    }
    s.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vers_gedcom() {
        assert_eq!(to_gedcom("12/03/1921"), "12 MAR 1921");
        assert_eq!(to_gedcom("1921"), "1921");
        assert_eq!(to_gedcom("vers 1850"), "ABT 1850");
        assert_eq!(to_gedcom("1er août 1914"), "1 AUG 1914");
        assert_eq!(to_gedcom("mars 1921"), "MAR 1921");
        assert_eq!(to_gedcom("avant 03/1900"), "BEF MAR 1900");
        assert_eq!(to_gedcom("entre 1850 et 1855"), "BET 1850 AND 1855");
        assert_eq!(to_gedcom("pendant la guerre"), "(pendant la guerre)");
    }

    #[test]
    fn depuis_gedcom() {
        assert_eq!(from_gedcom("12 MAR 1921"), "12/03/1921");
        assert_eq!(from_gedcom("ABT 1850"), "vers 1850");
        assert_eq!(from_gedcom("AUG 1914"), "août 1914");
        assert_eq!(from_gedcom("BET 1850 AND 1855"), "entre 1850 et 1855");
        assert_eq!(from_gedcom("(pendant la guerre)"), "pendant la guerre");
    }

    #[test]
    fn periodes() {
        for (fr, ged) in [("de 1900 à 1910", "FROM 1900 TO 1910"), ("depuis 1898", "FROM 1898"), ("jusqu’en 1917", "TO 1917"), ("de mars 1904 à 1910", "FROM MAR 1904 TO 1910")] {
            assert_eq!(to_gedcom(fr), ged);
            assert_eq!(from_gedcom(ged), fr);
        }
        assert_eq!(to_gedcom("1904-1910"), "FROM 1904 TO 1910");
        assert_eq!(to_gedcom("de passage à Paris"), "(de passage à Paris)");
    }
}
