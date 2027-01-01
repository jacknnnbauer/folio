use std::fs;

/// The page is the website's. Its own security rule forbids every connection, and here that would include the one
/// to the files; the rule in tauri.conf.json takes its place.
fn main() {
    println!("cargo:rerun-if-changed=../docs/folio.html");
    let page = fs::read_to_string("../docs/folio.html").expect("run `node build.mjs` first");
    let start = page.find(r#"<meta http-equiv="Content-Security-Policy""#).expect("the page has its rule");
    let end = start + page[start..].find('>').unwrap() + 1;
    fs::create_dir_all("web").unwrap();
    fs::write("web/index.html", format!("{}{}", &page[..start], &page[end..])).unwrap();
    tauri_build::build()
}
