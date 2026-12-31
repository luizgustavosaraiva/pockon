//! Writes down what is said in a WAV: `pockon-hear <model.tzf> <silero_vad.onnx> <language> < speech.wav`. One run for each speech:
//! nothing stays in memory between two. (Telling it the name "Pockon" did not help: strong enough to be written, it also came out
//! in 4 of 71 sentences without it.)
use std::io::Read;
use tinyasr::{DEFAULT_BEAM, Models, SAMPLE_RATE, Transcription};

/// 16-bit mono PCM of a WAV file, and its rate.
fn wav(b: &[u8]) -> Option<(Vec<f32>, u32)> {
    if b.get(..4)? != b"RIFF" || b.get(8..12)? != b"WAVE" {
        return None;
    }
    let (mut at, mut rate) = (12, 0);
    loop {
        let size = u32::from_le_bytes(b.get(at + 4..at + 8)?.try_into().ok()?) as usize;
        let body = at + 8;
        match b.get(at..at + 4)? {
            b"fmt " => {
                let f = b.get(body..body + 16)?;
                let word = |i: usize| u16::from_le_bytes([f[i], f[i + 1]]);
                if (word(0), word(2), word(14)) != (1, 1, 16) {
                    return None;
                }
                rate = u32::from_le_bytes(f[4..8].try_into().ok()?);
            }
            b"data" => {
                let d = &b[body..b.len().min(body.saturating_add(size))];
                let pcm = d.chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0).collect();
                return (8_000..=48_000).contains(&rate).then_some((pcm, rate));
            }
            _ => {}
        }
        at = body.checked_add(size)?.checked_add(size & 1)?;
    }
}

/// To the model's rate, with a windowed sinc: what is above the new rate's half goes away instead of folding back.
fn resample(x: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to {
        return x.to_vec();
    }
    let step = from as f64 / to as f64;
    let cut = (1.0 / step).min(1.0) * 0.94;
    let half = (16.0 / cut).ceil();
    (0..(x.len() as f64 / step) as usize)
        .map(|i| {
            let mid = i as f64 * step;
            let first = (mid - half).ceil().max(0.0) as usize;
            let last = ((mid + half).floor() as usize).min(x.len().saturating_sub(1));
            let (mut sum, mut all) = (0.0, 0.0);
            for (k, v) in x.iter().enumerate().take(last + 1).skip(first) {
                let d = k as f64 - mid;
                let a = std::f64::consts::PI * d * cut;
                let w = (if a.abs() < 1e-9 { 1.0 } else { a.sin() / a }) * (0.5 + 0.5 * (std::f64::consts::PI * d / half).cos());
                sum += w * *v as f64;
                all += w;
            }
            (sum / all) as f32
        })
        .collect()
}

fn run() -> Result<String, String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [model, vad, lang] = args.as_slice() else {
        return Err("pockon-hear <model.tzf> <silero_vad.onnx> <language> < speech.wav".into());
    };
    let mut file = Vec::new();
    std::io::stdin().read_to_end(&mut file).map_err(|e| e.to_string())?;
    let (pcm, rate) = wav(&file).ok_or("not a 16-bit mono WAV")?;
    let mut models = Models::load_file(model, vad)?;
    models.set_threads(std::thread::available_parallelism().map_or(1, |n| n.get().min(2)));
    let mut t = Transcription::new(&models, lang, DEFAULT_BEAM)?;
    t.push(&resample(&pcm, rate, SAMPLE_RATE));
    t.finish();
    let mut text = String::new();
    for w in t.flatten() {
        if !w.join && !text.is_empty() {
            text.push(' ');
        }
        text.push_str(&w.text);
    }
    Ok(text)
}

fn main() {
    match run() {
        Ok(text) => println!("{text}"),
        Err(why) => {
            eprintln!("pockon-hear: {why}");
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f64, rate: u32) -> Vec<f32> {
        (0..rate).map(|i| (std::f64::consts::TAU * hz * i as f64 / rate as f64).sin() as f32 * 0.5).collect()
    }
    fn loud(x: &[f32]) -> f32 {
        (x[1000..x.len() - 1000].iter().map(|v| v * v).sum::<f32>() / (x.len() - 2000) as f32).sqrt()
    }

    #[test]
    fn a_voice_passes_and_what_does_not_fit_goes_away() {
        let (low, high) = (resample(&tone(1000.0, 24_000), 24_000, 16_000), resample(&tone(11_000.0, 24_000), 24_000, 16_000));
        assert_eq!(low.len(), 16_000);
        assert!((loud(&low) - 0.3535).abs() < 0.005, "{}", loud(&low));
        assert!(loud(&high) < 0.002, "{}", loud(&high));
    }

    #[test]
    fn only_a_whole_header_is_read() {
        let mut f = b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0".to_vec();
        f.extend(16_000u32.to_le_bytes());
        f.extend(32_000u32.to_le_bytes());
        f.extend([2, 0, 16, 0]);
        f.extend(b"data\xff\xff\xff\xff\0\x40\0\xc0");
        assert_eq!(wav(&f), Some((vec![0.5, -0.5], 16_000)));
        for n in 0..44 {
            assert_eq!(wav(&f[..n]), None);
        }
        f[22] = 2; // two channels
        assert_eq!(wav(&f), None);
    }
}
