use std::{path::Path, process::exit};
use transcribe_cpp::{Model, RunOptions, Session};

const RATE: u32 = 16_000;

fn read_pcm(path: &str) -> Result<Vec<f32>, String> {
    let wav = hound::WavReader::open(path).map_err(|e| format!("{path}: {e}"))?;
    let spec = wav.spec();
    if spec.sample_rate != RATE || spec.channels != 1 || spec.bits_per_sample != 16 {
        return Err(format!("{path}: need 16 kHz mono 16-bit, got {spec:?}"));
    }
    wav.into_samples::<i16>().map(|s| s.map(|v| v as f32 / 32768.0).map_err(|e| e.to_string())).collect()
}

fn transcribe(session: &mut Session, run: &RunOptions, wav: &str) -> Result<String, String> {
    let pcm = read_pcm(wav)?;
    let r = session.run(&pcm, run).map_err(|e| format!("transcription failed: {e}"))?;
    Ok(r.text.trim().to_string())
}

fn reply(r: Result<String, String>) -> bool {
    match &r {
        Ok(text) => println!("{}", serde_json::json!({ "text": text })),
        Err(error) => println!("{}", serde_json::json!({ "error": error })),
    }
    r.is_ok()
}

fn main() {
    exit(run());
}

fn run() -> i32 {
    let (mut model, mut wav, mut language) = (None, None, "auto".to_string());
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--model" => model = args.next(),
            "--wav" => wav = args.next(),
            "--language" => language = args.next().unwrap_or_default(),
            other => return fail(format!("unknown argument {other}")),
        }
    }
    let Some(model) = model else { return fail("--model is required".into()) };
    if !Path::new(&model).is_file() {
        return fail(format!("model file not found: {model}"));
    }
    let Some(wav) = wav else { return fail("--wav is required".into()) };
    let loaded = match Model::load(&model) {
        Ok(m) => m,
        Err(e) => return fail(format!("model did not load: {e}")),
    };
    let mut session = match loaded.session() {
        Ok(s) => s,
        Err(e) => return fail(format!("session failed: {e}")),
    };
    let run = RunOptions { language: Some(language), ..Default::default() };
    if reply(transcribe(&mut session, &run, &wav)) { 0 } else { 1 }
}

fn fail(error: String) -> i32 {
    println!("{}", serde_json::json!({ "error": error }));
    1
}
